import { type Logger, OryxError } from "@oryxjs/core";
import { createTransport, type SendMailOptions } from "nodemailer";
import { z } from "zod";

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
 * Dedicated local preview channel for explicit `NODE_ENV=development` without SMTP.
 * Security tightening over specs/005-web-auth-linear-ui/spec.md FR-005:
 * - Isolated from ordinary createLogger/webLogger so no event name can bypass redaction.
 * - Uses controlled process.stdout.write single-line JSON (zero new dependency, no console.log).
 * - Omits recipient email `to`. Dev logs must NOT be treated as shareable redacted samples.
 */
function createDevMagicLinkPreviewLogger(): Pick<Logger, "info"> {
  return {
    info(obj: unknown, msg?: string) {
      const payload =
        typeof obj === "object" && obj !== null ? (obj as Record<string, unknown>) : { value: obj };
      const line = JSON.stringify({
        time: Date.now(),
        level: 30,
        name: "oryxjs-web",
        ...payload,
        msg: msg ?? "magic_link_dev_preview",
      });
      try {
        process.stdout.write(`${line}\n`);
      } catch {
        // Never break login preview flow if stdout cannot be written.
      }
    },
  };
}

/**
 * Sends a magic-link authentication email via SMTP, or emits an isolated local preview
 * ONLY when `NODE_ENV` is explicitly `"development"` and SMTP is completely unconfigured.
 */
export async function sendMagicLinkEmail(
  to: string,
  url: string,
  deps?: SendMagicLinkDeps,
): Promise<void> {
  const env = deps?.env ?? process.env;
  const nodeEnv = deps?.nodeEnv ?? env.NODE_ENV;
  const config = parseSmtpConfig(env);

  if (!config) {
    if (nodeEnv === "development") {
      const previewLogger = deps?.logger ?? createDevMagicLinkPreviewLogger();
      previewLogger.info(
        { module: "auth", event: "magic_link_dev_preview", url },
        "magic_link_dev_preview",
      );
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
