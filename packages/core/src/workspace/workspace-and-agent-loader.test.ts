import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  deriveAgentProfile,
  getCurrentAgentProfile,
  interpolateEnvVars,
  loadAgentProfiles,
  loadWorkspaceConfig,
  resolveWorkspaceRoot,
  runWithRequestContext,
} from "../index.js";

let rootDir: string;
const env = { SECRET: randomUUID(), ENDPOINT: "https://example.org/v1" };
const allowedProviderNames = new Set(["kimi"]);
const config = `providers:
  - name: kimi
    protocol: openai-compatible
    api_key: \${SECRET}
    base_url: \${ENDPOINT}
    headers: { authorization: 'Bearer \${SECRET}' }
    options: { reasoning_effort: low, timeout_ms: 1500 }
sandbox: { enabled: true }
memory: {}
`;
const agent = `---
description: \${SECRET}
provider: { name: kimi, model: kimi-k3.1-pro }
---
\${SECRET}
---
body`;
beforeEach(async () => {
  rootDir = await mkdtemp(join(tmpdir(), "oryx-"));
});
afterEach(async () => {
  await rm(rootDir, { recursive: true, force: true });
});
async function writeAgent(name: string, body = agent) {
  const agentDir = join(rootDir, "agents", name);
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, "AGENT.md"), body);
  return agentDir;
}
it("resolves an explicit root before env and cwd", () => {
  expect(resolveWorkspaceRoot("explicit", { ORYXJS_ROOT: rootDir })).toBe(resolve("explicit"));
  expect(resolveWorkspaceRoot(undefined, { ORYXJS_ROOT: rootDir })).toBe(rootDir);
  expect(resolveWorkspaceRoot(undefined, {})).toBe(resolve(".oryxjs"));
});
it("expands only selected scalars after parsing and normalizes connection options", async () => {
  await writeFile(join(rootDir, "config.yaml"), config);
  const local = "http://127.0.0.1:8080/v1";
  expect(
    (await loadWorkspaceConfig(rootDir, { ...env, ENDPOINT: local })).providers[0]?.baseUrl,
  ).toBe(local);
  const secret = `a: b # ${env.SECRET}`;
  const result = await loadWorkspaceConfig(rootDir, { ...env, SECRET: secret });
  expect(result).toEqual({
    providers: [
      {
        name: "kimi",
        protocol: "openai-compatible",
        apiKey: secret,
        baseUrl: env.ENDPOINT,
        headers: { authorization: `Bearer ${secret}` },
        options: { reasoningEffort: "low", timeoutMs: 1500 },
      },
    ],
    sandbox: {
      enabled: true,
      file: { allowedPaths: [] },
      shell: { allowedCommands: [], timeoutMs: 15000, maxOutputBytes: 65536 },
      http: {
        allowedDomains: [],
        timeoutMs: 15000,
        maxResponseBytes: 262144,
        allowPrivateNetwork: false,
      },
    },
    memory: {},
  });
  for (const value of [undefined, "  "]) {
    expect(() => interpolateEnvVars(`\${SECRET} \${EMPTY}`, { ...env, EMPTY: value })).toThrow(
      expect.objectContaining({
        code: "VALIDATION_ERROR",
        message: "Missing required environment variable: EMPTY",
      }),
    );
  }
});
it.each([
  config.replace(`    base_url: \${ENDPOINT}`, ""),
  config.replace(`\${ENDPOINT}`, "file:///tmp"),
  config.replace("low", "huge"),
  config.replace(
    "sandbox:",
    `  - { name: kimi, protocol: openai, api_key: '\${SECRET}' }\nsandbox:`,
  ),
  config.replace(`\${SECRET}`, `\${MISSING}`),
  `providers: [${env.SECRET}`,
])("rejects invalid global config #%# without exposing values", async (raw) => {
  await writeFile(join(rootDir, "config.yaml"), raw);
  await expect(loadWorkspaceConfig(rootDir, env)).rejects.toMatchObject({
    code: "VALIDATION_ERROR",
    message: expect.not.stringContaining(env.SECRET),
  });
});
it("preserves prompt fields, normalizes all frontmatter fields and scopes profiles", async () => {
  const agentDir = await writeAgent(
    "demo",
    agent
      .replace(
        "provider:",
        `identity: { agent_name: demo, prompt: '\${SECRET}' }
tools: [read]
mcp_servers: [local]
channels: [web]
notify_channels: [{type: webhook, url: '\${ENDPOINT}', format: feishu}]
schedules: [{id: morning, cron: '0 9 * * *', message: '\${SECRET}'}]
settings: {max_iterations: 50, max_history_turns: 200}
bootstrap: [README.md]
provider:`,
      )
      .replace("kimi-k3.1-pro", "m, max_output_tokens: 42, reasoning_effort: high, temperature: 0"),
  );
  await writeAgent("other", agent.replaceAll("\n", "\r\n"));
  const { registry, errors } = await loadAgentProfiles({ rootDir, allowedProviderNames, env });
  expect(errors).toEqual([]);
  const profile = registry.get("demo");
  expect(profile).toEqual({
    name: "demo",
    agentDir,
    description: `\${SECRET}`,
    instructions: `\${SECRET}\n---\nbody`,
    identity: { agentName: "demo", prompt: `\${SECRET}` },
    provider: {
      name: "kimi",
      model: "m",
      temperature: 0,
      maxOutputTokens: 42,
      reasoningEffort: "high",
    },
    tools: ["read"],
    mcpServers: ["local"],
    channels: ["web"],
    notifyChannels: [
      { name: "default", type: "webhook", config: { url: env.ENDPOINT, format: "feishu" } },
    ],
    schedules: [
      { id: "morning", cron: "0 9 * * *", timezone: "Asia/Shanghai", message: `\${SECRET}` },
    ],
    settings: { maxIterations: 50, maxHistoryTurns: 200 },
    bootstrap: ["README.md"],
  });
  const other = registry.get("other");
  expect(other).toMatchObject({
    tools: [],
    mcpServers: [],
    notifyChannels: [],
    schedules: [],
    channels: ["cli", "web"],
    bootstrap: ["AGENTS.md", "SOUL.md", "USER.md"],
    settings: { maxIterations: 10, maxHistoryTurns: 20 },
  });
  expect(other?.provider.temperature).toBeUndefined();
  expect(registry.has("demo")).toBe(true);
  const profiles = registry.list();
  expect(profiles).toHaveLength(2);
  await Promise.all(
    profiles.map((agentProfile) =>
      runWithRequestContext({ profile: { agentProfile } }, async () => {
        await Promise.resolve();
        expect(getCurrentAgentProfile()).toBe(agentProfile);
      }),
    ),
  );
  expect(() =>
    runWithRequestContext({ profile: { agentProfile: profile } }, () => {
      throw new Error("end");
    }),
  ).toThrow("end");
  expect(getCurrentAgentProfile()).toBeUndefined();
  registry.remove("demo");
  expect(registry.has("demo")).toBe(false);
});
it("isolates broken agents, ignores hidden entries and never follows links", async () => {
  const good = await writeAgent("good");
  await writeAgent(".hidden");
  await writeAgent("BAD");
  await writeAgent("broken", `---\nbad: [${env.SECRET}\n---\n`);
  await writeAgent("unknown", agent.replace("kimi", "other"));
  await writeAgent("mismatch", agent.replace("description:", "name: good\ndescription:"));
  await writeAgent(
    "missing",
    agent.replace(
      "description:",
      `notify_channels: [{type: webhook, url: '\${MISSING}'}]\ndescription:`,
    ),
  );
  await symlink(good, join(rootDir, "agents", "linked"));
  await mkdir(join(rootDir, "agents", "alias"));
  await symlink(join(good, "AGENT.md"), join(rootDir, "agents", "alias", "AGENT.md"));
  const logger = { error: vi.fn() };
  const { registry, errors } = await loadAgentProfiles({
    rootDir,
    allowedProviderNames,
    logger,
    env,
  });
  expect(registry.list().map((p) => p.name)).toEqual(["good"]);
  expect(errors).toHaveLength(7);
  expect(logger.error).toHaveBeenCalledTimes(7);
  expect(JSON.stringify([errors, logger.error.mock.calls])).not.toContain(env.SECRET);
});
it.each([
  "bad",
  agent.replace(`---\n\${SECRET}`, `\${SECRET}`),
  agent.replace("description:", "settings: {max_iterations: 51}\ndescription:"),
  agent.replace(
    "description:",
    "schedules: [{id: x, cron: x, timezone: Nowhere/Fake, message: x}]\ndescription:",
  ),
  agent.replace("kimi-k3.1-pro", "m, temperature: 3"),
])("rejects malformed profile #%#", (content) => {
  expect(() =>
    deriveAgentProfile({ content, agentDir: join(rootDir, "demo"), allowedProviderNames }),
  ).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR" }));
});
