import { type Logger, OryxError } from "@oryxjs/core";
import { createTransport, type SendMailOptions } from "nodemailer";
import { z } from "zod";
import { webLogger } from "~/server/logger";

if (Reflect.get(globalThis, "window") !== undefined) {
  throw new Error("~/server/email is server-only and must not be imported in client code");
}

const smtpConfigSchema = z.object({
  host: z.string().trim().min(1, "EMAIL_HOST is required"),
  port: z.coerce.number().int().min(1).max(65535),
  from: z.string().trim().min(1, "EMAIL_FROM is required"),
  password: z.string().min(1, "EMAIL_PASSWORD is required"),
});

export type SmtpConfig = z.infer<typeof smtpConfigSchema>;

export interface MailTransportLike {
  sendMail(mailOptions: SendMailOptions): Promise<unknown>;
}

export interface SendMagicLinkDeps {
  readonly env?: NodeJS.ProcessEnv;
  readonly nodeEnv?: string;
  readonly logger?: Pick<Logger, "info">;
  readonly transport?: MailTransportLike;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  '"': "&quot;",
  "'": "&#39;",
  "<": "&lt;",
  ">": "&gt;",
};

/**
 * Escapes HTML special characters to prevent attribute or markup injection in emails.
 */
export function escapeHtml(value: string): string {
  return value.replace(/[&"'<>]/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

/**
 * Parses SMTP configuration from env; returns `null` when completely unconfigured.
 */
export function parseSmtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  const raw = {
    host: env.EMAIL_HOST?.trim() ?? "",
    port: env.EMAIL_PORT?.trim() ?? "",
    from: env.EMAIL_FROM?.trim() ?? "",
    password: env.EMAIL_PASSWORD ?? "",
  };

  const hasAny =
    raw.host.length > 0 || raw.port.length > 0 || raw.from.length > 0 || raw.password.length > 0;

  if (!hasAny) {
    return null;
  }

  const parsed = smtpConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const reason = parsed.error.issues[0]?.message ?? "Invalid SMTP configuration";
    throw new OryxError(`Invalid SMTP configuration: ${reason}`, {
      code: "INTERNAL_ERROR",
    });
  }

  return parsed.data;
}

/**
 * Sends a magic-link authentication email via SMTP, or logs in development only.
 */
export async function sendMagicLinkEmail(
  to: string,
  url: string,
  deps?: SendMagicLinkDeps,
): Promise<void> {
  const env = deps?.env ?? process.env;
  const nodeEnv = deps?.nodeEnv ?? env.NODE_ENV ?? "development";
  const config = parseSmtpConfig(env);

  if (!config) {
    if (nodeEnv === "development") {
      const logger = deps?.logger ?? webLogger;
      logger.info({ to, url }, "magic_link_dev_preview");
      return;
    }

    throw new OryxError("SMTP configuration is required to send magic link emails", {
      code: "INTERNAL_ERROR",
    });
  }

  const transport =
    deps?.transport ??
    createTransport({
      host: config.host,
      port: config.port,
      secure: config.port === 465,
      auth: {
        user: config.from,
        pass: config.password,
      },
    });

  const safeUrl = escapeHtml(url);

  await transport.sendMail({
    from: config.from,
    to,
    subject: "登录 oryxjs",
    text: `点击链接登录 oryxjs：${url}`,
    html: `<p>点击下面的链接登录 oryxjs：</p><p><a href="${safeUrl}">${safeUrl}</a></p>`,
  });
}
