import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../..");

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
    const loopbackBinding = ["127.0.0.1:", "\\$", "{HOST_PORT}:", "\\$", "{CONTAINER_PORT}"].join(
      "",
    );
    expect(workflow).toContain(`-p "${loopbackBinding}"`);
    expect(workflow).toContain("if: always()");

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

    expect(deploymentDoc).not.toContain("EC2_");
    expect(deploymentDoc).not.toContain("auth_basic_user_file");
    expect(deploymentDoc).not.toContain(".htpasswd_oryxjs");
  });
});
