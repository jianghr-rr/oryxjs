import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../..");
const OBS_DIR = resolve(REPO_ROOT, "deploy/observability");
const shVar = (expr: string) => ["$", "{", expr, "}"].join("");

function readObsFile(relativePath: string): string {
  return readFileSync(resolve(OBS_DIR, relativePath), "utf8");
}

function getServiceBlock(compose: string, serviceName: string): string {
  const servicesStart = compose.indexOf("\nservices:\n");
  expect(servicesStart).toBeGreaterThan(-1);
  const rest = compose.slice(servicesStart + "\nservices:\n".length);
  const sectionEndMatch = rest.search(/\n[a-z]+:\n/);
  const servicesSection = sectionEndMatch > -1 ? rest.slice(0, sectionEndMatch) : rest;

  const marker = `  ${serviceName}:\n`;
  const start = servicesSection.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const afterStart = servicesSection.slice(start + marker.length);
  const nextService = afterStart.search(/\n {2}[a-z0-9-]+:\n/);
  return nextService > -1 ? afterStart.slice(0, nextService) : afterStart;
}

describe("L5 observability platform configuration contracts", () => {
  it("contains all required files under deploy/observability/", () => {
    const requiredFiles = [
      ".env.example",
      "compose.yaml",
      "config.alloy",
      "loki.yaml",
      "grafana/provisioning/datasources/loki.yaml",
      "grafana/provisioning/dashboards/dashboards.yaml",
      "grafana/dashboards/oryxjs-web-logs.json",
    ] as const;

    for (const file of requiredFiles) {
      expect(existsSync(resolve(OBS_DIR, file)), `missing ${file}`).toBe(true);
    }
  });

  it("compose.yaml pins four verified image digests, isolates networks/volumes/ports, and fails closed", () => {
    const compose = readObsFile("compose.yaml");

    expect(compose).not.toMatch(/^version:/m);
    expect(compose).not.toContain(":latest");
    expect(compose).not.toContain("DIRECT_URL");
    expect(compose).not.toContain("GRAFANA_BIND_HOST");
    expect(compose).not.toContain("0.0.0.0");

    // Four pinned image refs with 64-hex sha256 digest
    const pinnedImages = [
      /image:\s+tecnativa\/docker-socket-proxy:[^\s@]+@sha256:[0-9a-f]{64}/,
      /image:\s+grafana\/alloy:v(1\.(?:2[1-9]|[3-9]\d)\.\d+|[2-9]\.\d+\.\d+)@sha256:[0-9a-f]{64}/,
      /image:\s+grafana\/loki:3\.\d+\.\d+@sha256:[0-9a-f]{64}/,
      /image:\s+grafana\/grafana:(?!11\.)1[2-9]\.\d+\.\d+@sha256:[0-9a-f]{64}/,
    ];
    for (const pattern of pinnedImages) {
      expect(compose).toMatch(pattern);
    }

    const proxyBlock = getServiceBlock(compose, "socket-proxy");
    const alloyBlock = getServiceBlock(compose, "alloy");
    const lokiBlock = getServiceBlock(compose, "loki");
    const grafanaBlock = getServiceBlock(compose, "grafana");

    // Only socket-proxy mounts docker.sock; Alloy never mounts it directly
    expect(proxyBlock).toContain("/var/run/docker.sock:/var/run/docker.sock:ro");
    expect(alloyBlock).not.toContain("docker.sock");
    expect(lokiBlock).not.toContain("docker.sock");
    expect(grafanaBlock).not.toContain("docker.sock");

    // Minimal GET-only socket-proxy permissions
    for (const allowed of ["CONTAINERS=1", "EVENTS=1", "INFO=1", "NETWORKS=1"]) {
      expect(proxyBlock).toContain(allowed);
    }
    for (const denied of [
      "POST=0",
      "ALLOW_START=0",
      "ALLOW_STOP=0",
      "ALLOW_RESTARTS=0",
      "EXEC=0",
      "BUILD=0",
      "COMMIT=0",
      "CONFIGS=0",
      "IMAGES=0",
      "NODES=0",
      "PLUGINS=0",
      "SECRETS=0",
      "SERVICES=0",
      "SWARM=0",
      "SYSTEM=0",
      "TASKS=0",
      "VOLUMES=0",
      "AUTH=0",
      "DISTRIBUTION=0",
    ]) {
      expect(proxyBlock).toContain(denied);
    }

    // Zero host/public ports on proxy, alloy, loki; hardcoded 127.0.0.1 on grafana
    expect(proxyBlock).not.toContain("ports:");
    expect(alloyBlock).not.toContain("ports:");
    expect(lokiBlock).not.toContain("ports:");
    expect(grafanaBlock).toContain(`"127.0.0.1:${shVar("GRAFANA_PORT:-3030")}:3000"`);

    // Grafana hardening & fail-closed admin password
    expect(grafanaBlock).toContain(
      `GF_SECURITY_ADMIN_PASSWORD=${shVar("GRAFANA_ADMIN_PASSWORD:?GRAFANA_ADMIN_PASSWORD is required")}`,
    );
    expect(grafanaBlock).toContain("GF_AUTH_ANONYMOUS_ENABLED=false");
    expect(grafanaBlock).toContain("GF_USERS_ALLOW_SIGN_UP=false");
    expect(grafanaBlock).toContain("GF_USERS_VIEWERS_CAN_EDIT=false");
    expect(grafanaBlock).toContain("GF_ANALYTICS_REPORTING_ENABLED=false");
    expect(grafanaBlock).toContain("GF_ANALYTICS_CHECK_FOR_UPDATES=false");

    // Alloy persistent storage path
    expect(alloyBlock).toContain("--storage.path=/var/lib/alloy/data");

    // Internal networks
    const networksIdx = compose.indexOf("\nnetworks:\n");
    expect(networksIdx).toBeGreaterThan(-1);
    const volumesIdx = compose.indexOf("\nvolumes:\n");
    expect(volumesIdx).toBeGreaterThan(networksIdx);
    const networksSection = compose.slice(networksIdx, volumesIdx);
    expect(networksSection).toMatch(/socket-internal:[\s\S]*?internal:\s+true/);
    expect(networksSection).toMatch(/logs-internal:[\s\S]*?internal:\s+true/);
    expect(networksSection).toContain("grafana-access:");

    // Project-scoped named volumes (no hardcoded shared name:)
    const volumesSection = compose.slice(volumesIdx);
    expect(volumesSection).toContain("alloy_data:");
    expect(volumesSection).toContain("loki_data:");
    expect(volumesSection).toContain("grafana_data:");
    expect(volumesSection).not.toMatch(/^\s+name:/m);
  });

  it(".env.example provides non-sensitive placeholders with empty password and no bind override", () => {
    const envExample = readObsFile(".env.example");
    expect(envExample).toContain("COMPOSE_PROJECT_NAME=oryxjs-logs");
    expect(envExample).toContain("TARGET_CONTAINER_NAME=oryxjs");
    expect(envExample).toContain("LOG_ENVIRONMENT=production");
    expect(envExample).toContain("GRAFANA_PORT=3030");
    expect(envExample).toContain("GRAFANA_ADMIN_USER=admin");
    expect(envExample).toMatch(/^GRAFANA_ADMIN_PASSWORD=$/m);
    expect(envExample).toContain("DOCKER_PROXY_URL=http://socket-proxy:2375");
    expect(envExample).not.toContain("GRAFANA_BIND_HOST");
    expect(envExample).not.toContain("DIRECT_URL");
  });

  it("config.alloy filters exactly, keeps only two low-cardinality labels, and applies Option B", () => {
    const alloy = readObsFile("config.alloy");

    expect(alloy).toContain('sys.env("DOCKER_PROXY_URL")');
    expect(alloy).toContain('sys.env("TARGET_CONTAINER_NAME")');
    expect(alloy).toContain('sys.env("LOG_ENVIRONMENT")');
    expect(alloy).toContain('action        = "keep"');
    expect(alloy).toContain('source_labels = ["__meta_docker_container_name"]');
    expect(alloy).toContain('service_name = "oryxjs-web"');

    // Option B: parse JSON, drop malformed, exact process check, drop dev preview, preserve body
    expect(alloy).toMatch(/drop_malformed\s*=\s*true/);
    expect(alloy).toMatch(/eq \.name \\?"oryxjs-web\\?"/);
    expect(alloy).toMatch(/value\s*=\s*"magic_link_dev_preview"/);
    expect(alloy).not.toMatch(/^\s*stage\.labels\b/m);
    expect(alloy).not.toMatch(/^\s*stage\.output\b/m);
    expect(alloy).not.toContain("/var/run/docker.sock");
    expect(alloy).toContain("http://loki:3100/loki/api/v1/push");
  });

  it("loki.yaml configures single-process TSDB v13 filesystem storage with 168h retention compactor", () => {
    const loki = readObsFile("loki.yaml");

    expect(loki).toContain("auth_enabled: false");
    expect(loki).toContain("replication_factor: 1");
    expect(loki).toContain("from: 2026-01-01");
    expect(loki).toContain("store: tsdb");
    expect(loki).toContain("object_store: filesystem");
    expect(loki).toContain("schema: v13");
    expect(loki).toContain("period: 24h");
    expect(loki).toContain("retention_period: 168h");
    expect(loki).toContain("reject_old_samples_max_age: 168h");
    expect(loki).toContain("allow_structured_metadata: false");
    expect(loki).toContain("working_directory: /loki/compactor");
    expect(loki).toContain("retention_enabled: true");
    expect(loki).toContain("retention_delete_delay: 2h");
    expect(loki).toContain("delete_request_store: filesystem");
  });

  it("Grafana provisions read-only oryxjs-loki datasource and 6-panel dashboard with valid LogQL", () => {
    const datasource = readObsFile("grafana/provisioning/datasources/loki.yaml");
    expect(datasource).toContain("uid: oryxjs-loki");
    expect(datasource).toContain("type: loki");
    expect(datasource).toContain("url: http://loki:3100");
    expect(datasource).toContain("isDefault: true");
    expect(datasource).toContain("editable: false");

    const dashboardsProv = readObsFile("grafana/provisioning/dashboards/dashboards.yaml");
    expect(dashboardsProv).toContain("/etc/grafana/dashboards");
    expect(dashboardsProv).toContain("allowUiUpdates: false");

    const rawDashboard = readObsFile("grafana/dashboards/oryxjs-web-logs.json");
    const dashboard = JSON.parse(rawDashboard) as {
      editable: boolean;
      time: { from: string; to: string };
      templating: { list: Array<{ name: string; datasource?: { uid?: string } }> };
      panels: Array<{
        title: string;
        datasource?: { uid?: string };
        targets?: Array<{ expr: string; datasource?: { uid?: string } }>;
      }>;
    };

    expect(dashboard.editable).toBe(false);
    expect(dashboard.time.from).toBe("now-15m");
    expect(dashboard.time.to).toBe("now");
    expect(dashboard.panels.length).toBe(6);

    const varNames = dashboard.templating.list.map((v) => v.name);
    for (const expectedVar of ["environment", "release", "traceId"]) {
      expect(varNames).toContain(expectedVar);
    }

    for (const v of dashboard.templating.list) {
      if (v.datasource) {
        expect(v.datasource.uid).toBe("oryxjs-loki");
      }
    }

    for (const panel of dashboard.panels) {
      expect(panel.datasource?.uid).toBe("oryxjs-loki");
      expect(panel.targets?.length).toBeGreaterThan(0);
      for (const target of panel.targets ?? []) {
        expect(target.datasource?.uid).toBe("oryxjs-loki");
        expect(target.expr).toContain('__error__=""');
      }
    }

    // Verify P95 puts __error__="" AFTER unwrap durationMs and aggregates globally with by ()
    const p95Panel = dashboard.panels.find((p) => p.title.includes("P95"));
    expect(p95Panel).toBeDefined();
    const p95Expr = p95Panel?.targets?.[0]?.expr ?? "";
    expect(p95Expr).toContain('| unwrap durationMs | __error__=""');
    expect(p95Expr).toMatch(/\)\s+by\s+\(\)\s*$/);

    // Verify slow requests and request volume exclude /health and /assets/*
    const allExprs = dashboard.panels
      .flatMap((p) => p.targets ?? [])
      .map((t) => t.expr)
      .join("\n");
    expect(allExprs).toContain('path != "/health"');
    expect(allExprs).toContain('path != "/assets/*"');
    expect(allExprs).toContain('event="http_request_failed"');
    expect(allExprs).toContain('level=~"50|60" or status=~"5[0-9]{2}"');
  });
});
