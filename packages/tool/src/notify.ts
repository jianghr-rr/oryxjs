import { getCurrentAgentProfile, SandboxViolationError } from "@oryxjs/core";
import { z } from "zod";
import { defineTool, failure, success } from "./define-tool.js";
import { request } from "./http-tools.js";
import type { WhitelistSandbox } from "./whitelist-sandbox.js";

const webhook = z.object({
  url: z.url({ protocol: /^https?$/ }),
  format: z.enum(["generic", "feishu", "wecom", "dingtalk", "slack"]).default("generic"),
});
export type WebhookPayloadFormat = z.infer<typeof webhook>["format"];
export interface NotifyTarget {
  readonly channelType: string;
  readonly config: Readonly<Record<string, string>>;
}
interface Options {
  readonly signal?: AbortSignal;
}
export interface NotifyChannelAdapter {
  send(target: NotifyTarget, content: string, options?: Options): Promise<void>;
}
// Some chat services acknowledge transport with 200 even on application errors.
function checkDelivery(format: WebhookPayloadFormat, body: string) {
  if (format === "generic" || format === "slack" || !body.trim().startsWith("{")) return;
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    throw new Error("Invalid webhook response");
  }
  const parsed = z
    .object({
      code: z.coerce.number().optional(),
      StatusCode: z.coerce.number().optional(),
      errcode: z.coerce.number().optional(),
    })
    .safeParse(message);
  if (!parsed.success || Object.values(parsed.data).some((code) => code !== 0))
    throw new Error("Webhook rejected notification");
}
function payload(format: WebhookPayloadFormat, content: string) {
  switch (format) {
    case "generic":
      return { content };
    case "feishu":
      return { msg_type: "text", content: { text: content } };
    case "wecom":
    case "dingtalk":
      return { msgtype: "text", text: { content } };
    case "slack":
      return { text: content };
  }
}
export class WebhookNotifyAdapter implements NotifyChannelAdapter {
  constructor(private readonly sandbox: WhitelistSandbox) {}
  async send(target: NotifyTarget, content: string, options?: Options) {
    const parsed = webhook.safeParse(target.config);
    if (target.channelType !== "webhook" || !parsed.success)
      throw new Error("Invalid webhook configuration");
    const { url, format } = parsed.data;
    const result = await request(
      this.sandbox,
      { url, body: payload(format, content) },
      options?.signal,
    );
    if (!result.success) throw new Error(result.error);
    checkDelivery(format, result.content);
  }
}
export function createNotifyTool(
  sandbox: WhitelistSandbox,
  adapter: NotifyChannelAdapter = new WebhookNotifyAdapter(sandbox),
) {
  return defineTool({
    name: "notify",
    description:
      "Send plain text to a configured notification channel, defaulting to the first channel.",
    parameters: z.strictObject({
      content: z.string().min(1),
      channel: z.string().min(1).optional(),
    }),
    async execute({ content, channel }, options) {
      const channels = getCurrentAgentProfile()?.notifyChannels;
      const selected =
        channel === undefined ? channels?.[0] : channels?.find((c) => c.name === channel);
      if (!selected) return failure("Notification channel not configured");
      const parsed = webhook.safeParse(selected.config);
      if (selected.type !== "webhook" || !parsed.success)
        return failure("Invalid webhook configuration");
      sandbox.enforce({ type: "HTTP_REQUEST", target: parsed.data.url });
      try {
        await adapter.send(
          { channelType: selected.type, config: selected.config },
          content,
          options,
        );
        return success("Notification sent");
      } catch (error) {
        options?.signal?.throwIfAborted();
        if (error instanceof SandboxViolationError)
          throw new SandboxViolationError("Notification target denied");
        return failure("Notification delivery failed");
      }
    },
  });
}
