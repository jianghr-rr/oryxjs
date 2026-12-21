import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../..");

const shVar = (name: string) => ["$", "{", name, "}"].join("");
const ghaExpr = (expr: string) => ["$", "{{ ", expr, " }}"].join("");

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(REPO_ROOT, relativePath), "utf8");
}

describe("Phase 3 deployment and security configuration contracts", () => {
  it("Dockerfile builds @oryxjs/storage and copies runtime artifacts without running migrations", () => {
    const dockerfile = readRepoFile("Dockerfile");

    expect(dockerfile).toContain("apk add --no-cache git openssl");
    expect(dockerfile).toContain("RUN pnpm --filter @oryxjs/web... build");

    expect(dockerfile).toContain("/repo/packages/storage/node_modules");
    expect(dockerfile).toContain("/app/packages/storage/node_modules");
    expect(dockerfile).toContain("/repo/packages/storage/dist");
    expect(dockerfile).toContain("/app/packages/storage/dist");
    expect(dockerfile).toContain("/repo/packages/storage/package.json");
    expect(dockerfile).toContain("/app/packages/storage/package.json");

    expect(dockerfile).toContain("USER node-app");
    expect(dockerfile).toContain('CMD ["node", "server/start.mjs"]');

    // L4: APP_RELEASE -> ORYX_RELEASE must live after COPY instructions and before USER node-app
    const lastCopyIndex = dockerfile.lastIndexOf("COPY --from=builder");
    const argIndex = dockerfile.indexOf("ARG APP_RELEASE=");
    const envIndex = dockerfile.indexOf(`ENV ORYX_RELEASE=${shVar("APP_RELEASE")}`);
    const labelIndex = dockerfile.indexOf(
      `LABEL org.opencontainers.image.version="${shVar("APP_RELEASE")}"`,
    );
    const userIndex = dockerfile.indexOf("USER node-app");
    expect(lastCopyIndex).toBeGreaterThan(-1);
    expect(argIndex).toBeGreaterThan(lastCopyIndex);
    expect(envIndex).toBeGreaterThan(argIndex);
    expect(labelIndex).toBeGreaterThan(argIndex);
    expect(userIndex).toBeGreaterThan(envIndex);
    expect(userIndex).toBeGreaterThan(labelIndex);

    expect(dockerfile).not.toContain("prisma migrate");
    expect(dockerfile).not.toContain("db push");
    expect(dockerfile).not.toContain("DIRECT_URL");
  });

  it("deploy.yml injects runtime auth/DB secrets cleanly and never passes DIRECT_URL", () => {
    const workflow = readRepoFile(".github/workflows/deploy.yml");

    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
    expect(workflow).toContain("group: deploy-oryxjs-tencent-cloud");
    expect(workflow).toContain("run: pnpm verify");
    expect(workflow).toContain("umask 077");
    expect(workflow).toContain("chmod 600 oryxjs.env");
    expect(workflow).toContain("bash -s <<'EOF'");
    expect(workflow).toContain(`-p "127.0.0.1:${shVar("HOST_PORT")}:${shVar("CONTAINER_PORT")}"`);
    expect(workflow).toContain("if: always()");

    // L4: build-arg APP_RELEASE across all build branches, graceful stop, json-file rotation, never in .env
    expect(workflow).toContain(`IMAGE_TAG='${ghaExpr("steps.tags.outputs.image_tag")}'`);
    const buildArgMatches = workflow.match(/--build-arg "APP_RELEASE=\$\{IMAGE_TAG\}"/g) ?? [];
    expect(buildArgMatches.length).toBe(3);

    expect(workflow).toContain(`docker container inspect "${shVar("CONTAINER_NAME")}"`);
    expect(workflow).toContain(`docker stop --time 15 "${shVar("CONTAINER_NAME")}"`);
    expect(workflow).toContain(`docker rm "${shVar("CONTAINER_NAME")}"`);
    expect(workflow).not.toContain("docker rm -f");

    expect(workflow).toContain("--stop-timeout 15");
    expect(workflow).toContain("--log-driver json-file");
    expect(workflow).toContain("--log-opt max-size=20m");
    expect(workflow).toContain("--log-opt max-file=5");

    const envRenderStart = workflow.indexOf("- name: Render .env from secrets");
    const envRenderEnd = workflow.indexOf("- name: Setup SSH key");
    expect(envRenderStart).toBeGreaterThan(-1);
    expect(envRenderEnd).toBeGreaterThan(envRenderStart);
    const envRenderBlock = workflow.slice(envRenderStart, envRenderEnd);
    expect(envRenderBlock).not.toContain("ORYX_RELEASE");
    expect(envRenderBlock).not.toContain("APP_RELEASE");

    // L4: Wait for health splits polling & log fetching into two SSH calls and filters fail-closed via jq
    const healthStart = workflow.indexOf("- name: Wait for health on server");
    const healthEnd = workflow.indexOf("- name: Cleanup local secrets");
    expect(healthStart).toBeGreaterThan(-1);
    expect(healthEnd).toBeGreaterThan(healthStart);
    const healthBlock = workflow.slice(healthStart, healthEnd);
    const sshCalls = healthBlock.match(/ssh tencent\b/g) ?? [];
    expect(sshCalls.length).toBe(2);
    expect(healthBlock).toContain(`--filter "name=^/${shVar("CONTAINER_NAME")}$"`);
    expect(healthBlock).toContain("State.ExitCode");
    expect(healthBlock).toContain("State.OOMKilled");
    expect(healthBlock).toContain("RestartCount");
    expect(healthBlock).toContain(`docker logs --tail=200 '${ghaExpr("env.CONTAINER_NAME")}' 2>&1`);
    expect(healthBlock).toContain("jq -Rc -s -f .github/scripts/filter-ci-logs.jq");
    expect(healthBlock).toContain("filter_unavailable");
    expect(healthBlock).toContain("filter_failed");
    expect(healthBlock).not.toContain("docker rm");
    expect(healthBlock).not.toContain(
      `docker logs --tail=200 "${shVar("CONTAINER_NAME")}" || true`,
    );

    const requiredSecrets = [
      "ORYX_DATABASE_URL",
      "ORYX_BETTER_AUTH_SECRET",
      "ORYX_BETTER_AUTH_URL",
    ] as const;

    for (const secretName of requiredSecrets) {
      expect(workflow).toContain(`\${{ secrets.${secretName} }}`);
      expect(workflow).toContain(`: "\${${secretName}:?`);
    }

    const optionalSecrets = [
      "ORYX_GITHUB_CLIENT_ID",
      "ORYX_GITHUB_CLIENT_SECRET",
      "ORYX_EMAIL_HOST",
      "ORYX_EMAIL_PORT",
      "ORYX_EMAIL_FROM",
      "ORYX_EMAIL_PASSWORD",
      "ORYX_AUTH_ALLOWED_EMAILS",
    ] as const;

    for (const secretName of optionalSecrets) {
      expect(workflow).toContain(`\${{ secrets.${secretName} }}`);
    }

    expect(workflow).not.toContain("DIRECT_URL");
    expect(workflow).not.toContain("ORYX_DIRECT_URL");
    expect(workflow).not.toContain("EC2_");

    // Prometheus P0: optional non-blocking scrape network connect after docker run (never replaces default network)
    expect(workflow).toContain("SCRAPE_NETWORK: oryxjs-scrape");
    expect(workflow).toContain(`docker network inspect "${shVar("SCRAPE_NETWORK")}"`);
    expect(workflow).toContain(
      `docker network connect "${shVar("SCRAPE_NETWORK")}" "${shVar("CONTAINER_NAME")}"`,
    );
    expect(workflow).toContain(
      `if [ "${shVar("NET_DRIVER")}" = "bridge" ] && [ "${shVar("NET_INTERNAL")}" = "true" ]`,
    );
    expect(workflow).toContain("::warning::");
  });

  it("Baota Nginx template removes site-wide Basic Auth while keeping /metrics 403 and proxy headers", () => {
    const nginxTpl = readRepoFile("deploy/tencent-cloud/nginx/oryxjs-baota-vhost.conf.tpl");

    expect(nginxTpl).toContain("location = /metrics");
    expect(nginxTpl).toContain("return 403;");
    expect(nginxTpl).toContain("proxy_pass http://127.0.0.1:3020;");
    expect(nginxTpl).toContain("X-Forwarded-Proto");
    expect(nginxTpl).toContain("X-Request-ID");

    expect(nginxTpl).toContain("<your-domain>");
    expect(nginxTpl).not.toContain("auth_basic");
    expect(nginxTpl).not.toContain("auth_basic_user_file");
    expect(nginxTpl).not.toContain(".htpasswd");
  });

  it(".env.example documents database and auth vars without VITE_ leakage", () => {
    const envExample = readRepoFile(".env.example");

    const documentedVars = [
      "DATABASE_URL=",
      "DIRECT_URL=",
      "BETTER_AUTH_SECRET=",
      "BETTER_AUTH_URL=",
      "GITHUB_CLIENT_ID=",
      "GITHUB_CLIENT_SECRET=",
      "EMAIL_HOST=",
      "EMAIL_PORT=",
      "EMAIL_FROM=",
      "EMAIL_PASSWORD=",
      "AUTH_ALLOWED_EMAILS=",
    ] as const;

    for (const entry of documentedVars) {
      expect(envExample).toContain(entry);
    }

    expect(envExample).not.toMatch(/^VITE_(BETTER_AUTH|GITHUB|EMAIL|DATABASE|DIRECT)/m);
  });

  it("docs/Deployment.md synchronizes Secrets, explicit pnpm db:deploy, and Baota auth baseline", () => {
    const deploymentDoc = readRepoFile("docs/Deployment.md");

    expect(deploymentDoc).toContain("ORYX_DATABASE_URL");
    expect(deploymentDoc).toContain("ORYX_BETTER_AUTH_SECRET");
    expect(deploymentDoc).toContain("ORYX_BETTER_AUTH_URL");
    expect(deploymentDoc).toContain("ORYX_GITHUB_CLIENT_ID");
    expect(deploymentDoc).toContain("ORYX_EMAIL_PASSWORD");
    expect(deploymentDoc).toContain("ORYX_AUTH_ALLOWED_EMAILS");
    expect(deploymentDoc).toContain("DIRECT_URL");
    expect(deploymentDoc).toContain("pnpm db:deploy");
    expect(deploymentDoc).toContain("-p 127.0.0.1:3020:3000");
    expect(deploymentDoc).toContain("403");
    expect(deploymentDoc).toContain("/api/v1/me");
    expect(deploymentDoc).toContain("/console");

    // L4: rollback matches deploy params, graceful stop, rotation, export note, pre-L4 note, Compose note, release query
    expect(deploymentDoc).toContain("docker stop --time 15");
    expect(deploymentDoc).not.toContain("docker rm -f oryxjs");
    expect(deploymentDoc).toContain("--stop-timeout 15");
    expect(deploymentDoc).toContain("--log-driver json-file");
    expect(deploymentDoc).toContain("--log-opt max-size=20m");
    expect(deploymentDoc).toContain("--log-opt max-file=5");
    expect(deploymentDoc).toContain("ORYX_RELEASE");
    expect(deploymentDoc).toContain("docker-compose.yml");
    expect(deploymentDoc).toContain("select(.release == $rel)");
    expect(deploymentDoc).toContain("docker logs -t");
    expect(deploymentDoc).toContain("早于 L4");
    expect(deploymentDoc).toContain("导出");

    expect(deploymentDoc).not.toContain("EC2_");
    expect(deploymentDoc).not.toContain("auth_basic_user_file");
    expect(deploymentDoc).not.toContain(".htpasswd_oryxjs");

    // Prometheus P0/P1 monitoring docs: rollback connect, capacity, troubleshooting, emergency stop & teardown
    expect(deploymentDoc).toContain("docker network connect oryxjs-scrape oryxjs");
    expect(deploymentDoc).toContain("compose.metrics.yaml");
    expect(deploymentDoc).toContain("stop prometheus");
    expect(deploymentDoc).toContain("disableDeletion: true");
    expect(deploymentDoc).toContain("oryxjs-web-metrics");
    expect(deploymentDoc).toContain("oryxjs-prometheus");
  });
});
