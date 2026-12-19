import { expect, it } from "vitest";

it("records one real model reply in PostgreSQL", async () => {
  const required = [
    "ORYXJS_ROOT",
    "ORYX_SMOKE_API_KEY",
    "ORYX_SMOKE_BASE_URL",
    "ORYX_SMOKE_MODEL",
    "DATABASE_URL",
  ];
  const env = Object.fromEntries(required.map((key) => [key, process.env[key]?.trim()]));
  const missing = required.filter((key) => !env[key]);
  if (missing.length) throw new Error(`Missing smoke configuration: ${missing.join(", ")}`);

  const { loadWorkspaceConfig, loadAgentProfiles, createTraceId, runWithRequestContext } =
    await import("../../packages/core/dist/index.js");
  const { createProviderService } = await import("../../packages/provider/dist/index.js");
  const { getDb, disconnectDb, createLlmCallAuditStore } = await import(
    "../../packages/storage/dist/index.js"
  );
  const { providers } = await loadWorkspaceConfig();
  const connection = providers.find((p) => p.name === "smoke");
  if (
    !connection ||
    connection.apiKey !== env.ORYX_SMOKE_API_KEY ||
    connection.baseUrl !== env.ORYX_SMOKE_BASE_URL
  ) {
    throw new Error("Check the smoke connection in config.yaml");
  }
  const { registry } = await loadAgentProfiles({
    allowedProviderNames: new Set(providers.map((p) => p.name)),
  });
  const profile = registry.get("smoke");
  if (profile?.provider.name !== "smoke" || profile.provider.model !== env.ORYX_SMOKE_MODEL) {
    throw new Error("Check agents/smoke/AGENT.md and ORYX_SMOKE_MODEL");
  }
  const traceId = createTraceId();
  const sessionId = `oneshot:${traceId}`;
  try {
    const db = getDb();
    expect(await db.llmCall.count({ where: { sessionId } })).toBe(0);
    const service = createProviderService({
      providers: [connection],
      auditStore: createLlmCallAuditStore(db),
    });
    const response = await runWithRequestContext(
      { traceId, profile: { agentProfile: profile } },
      () =>
        service.chat({
          sessionId,
          profile,
          prompt: {
            systemPrompt: "Answer briefly.",
            messages: [{ role: "user", content: "Reply OK." }],
          },
        }),
    );
    expect(response.text.trim().length).toBeGreaterThan(0);
    expect(response.usage.inputTokens).not.toBeNull();
    expect(response.usage.outputTokens).not.toBeNull();
    const rows = await db.llmCall.findMany({ where: { sessionId, traceId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      success: true,
      provider: "smoke",
      model: profile.provider.model,
      ...response.usage,
    });
  } catch (cause) {
    // Vitest prints nested error causes, which may include raw vendor request data.
    if (cause instanceof Error && cause.name === "OryxError") {
      throw new Error(`Smoke request failed: ${cause.message} (traceId: ${traceId})`);
    }
    throw cause;
  } finally {
    await disconnectDb();
  }
}, 90_000);
