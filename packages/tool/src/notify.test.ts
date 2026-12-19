import { createServer } from "node:http";
import {
  deriveAgentProfile,
  runWithRequestContext,
  SandboxViolationError,
  sandboxConfigSchema,
} from "@oryxjs/core";
import { expect, it, vi } from "vitest";
import { createNotifyTool, WebhookNotifyAdapter } from "./notify.js";
import { createWhitelistSandbox } from "./whitelist-sandbox.js";

const sandbox = createWhitelistSandbox(
  sandboxConfigSchema.parse({
    http: { allowed_domains: ["127.0.0.1", "example.org"], allow_private_network: true },
  }),
);
function notify(url: string, channel?: string, tool = createNotifyTool(sandbox)) {
  const agentProfile = deriveAgentProfile({
    agentDir: "demo",
    allowedProviderNames: new Set(["p"]),
    env: { URL: url },
    content: `---
description: demo
provider: {name: p, model: m}
notify_channels:
  - type: webhook
    url: \${URL}
  - {name: second, type: webhook, url: 'https://example.org/2'}
---
`,
  });
  return runWithRequestContext({ profile: { agentProfile } }, () =>
    tool.execute({ content: "hi", channel }),
  );
}
it("selects only the current profile channel and authorizes before sending", async ({
  onTestFinished,
}) => {
  const enforce = vi.spyOn(sandbox, "enforce");
  onTestFinished(() => {
    enforce.mockRestore();
  });
  const send = vi.fn(async () => {});
  const tool = createNotifyTool(sandbox, { send });
  expect((await tool.execute({ content: "hi" })).success).toBe(false);
  expect((await notify("https://example.org", "missing", tool)).success).toBe(false);
  await expect(notify("https://blocked.invalid", undefined, tool)).rejects.toThrow(
    SandboxViolationError,
  );
  expect(send).not.toHaveBeenCalled();
  enforce.mockClear();
  await Promise.all([
    notify("https://example.org/1", undefined, tool),
    notify("https://example.org", "second", tool),
  ]);
  expect(enforce).toHaveBeenCalledBefore(send);
  expect(send.mock.calls).toMatchObject([
    [{ config: { url: "https://example.org/1" } }, "hi", undefined],
    [{ config: { url: "https://example.org/2" } }, "hi", undefined],
  ]);
});
it("maps five formats, rejects redirects, cancellation and 500 without returning secrets", async ({
  onTestFinished,
}) => {
  const requests: unknown[] = [];
  const secret = crypto.randomUUID();
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    if (req.url === "/jump") res.writeHead(307, { location: "/other" });
    if (req.url === "/rejected") {
      res.end(JSON.stringify({ errcode: 1, errmsg: secret }));
      return;
    }
    if (req.url?.includes(secret)) res.statusCode = 500;
    res.end(secret);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const url = `http://127.0.0.1:${address.port}`;
  const adapter = new WebhookNotifyAdapter(sandbox);
  for (const format of ["generic", "feishu", "wecom", "dingtalk", "slack"])
    await adapter.send({ channelType: "webhook", config: { url, format } }, "hi");
  const text = { msgtype: "text", text: { content: "hi" } };
  expect(requests).toEqual([
    { content: "hi" },
    { msg_type: "text", content: { text: "hi" } },
    text,
    text,
    { text: "hi" },
  ]);
  expect((await notify(`${url}/jump`)).success).toBe(false);
  const failed = await notify(`${url}/${secret}`);
  expect(failed.success).toBe(false);
  expect(JSON.stringify(failed)).not.toContain(secret);
  await expect(
    adapter.send({ channelType: "webhook", config: { url: `${url}/${secret}` } }, "hi"),
  ).rejects.toThrow("500");
  await expect(
    adapter.send({ channelType: "webhook", config: { url } }, "hi", {
      signal: AbortSignal.abort(),
    }),
  ).rejects.toThrow();
  expect(requests).toHaveLength(8);
  await expect(
    adapter.send(
      { channelType: "webhook", config: { url: `${url}/rejected`, format: "wecom" } },
      "hi",
    ),
  ).rejects.toThrow("rejected");
});
