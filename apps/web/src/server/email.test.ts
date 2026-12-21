import { Writable } from "node:stream";
import { createLogger, isOryxError } from "@oryxjs/core";
import type { SendMailOptions } from "nodemailer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { escapeHtml, parseSmtpConfig, sendMagicLinkEmail } from "./email";

describe("email server mailer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("throws immediately when imported in a browser-like environment", async () => {
    vi.resetModules();
    vi.stubGlobal("window", {});
    await expect(import("./email")).rejects.toThrow(/server-only/i);
  });

  it("escapes HTML special characters in magic link URLs", () => {
    expect(escapeHtml(`https://oryx.dev/verify?a=1&b="x"'<tag>`)).toBe(
      "https://oryx.dev/verify?a=1&amp;b=&quot;x&quot;&#39;&lt;tag&gt;",
    );
  });

  it("rejects partial or invalid SMTP configuration without leaking password", () => {
    const secret = "smtp-secret-token";
    let caught: unknown;
    try {
      parseSmtpConfig({
        EMAIL_HOST: "smtp.example.com",
        EMAIL_PORT: "465",
        EMAIL_PASSWORD: secret,
      });
    } catch (error) {
      caught = error;
    }

    expect(isOryxError(caught)).toBe(true);
    if (isOryxError(caught)) {
      expect(caught.code).toBe("INTERNAL_ERROR");
      expect(caught.message).not.toContain(secret);
    }
  });

  it("throws in production when SMTP is unconfigured without logging the magic link", async () => {
    const infoSpy = vi.fn();
    let caught: unknown;
    try {
      await sendMagicLinkEmail("user@example.com", "https://oryx.dev/api/auth/magic-link/verify", {
        env: {},
        nodeEnv: "production",
        logger: { info: infoSpy },
      });
    } catch (error) {
      caught = error;
    }

    expect(isOryxError(caught)).toBe(true);
    expect(infoSpy).not.toHaveBeenCalled();
  });

  it("logs via dedicated preview logger only when NODE_ENV is explicitly development and omits recipient email", async () => {
    const infoSpy = vi.fn();
    await sendMagicLinkEmail("dev@example.com", "http://localhost:3000/verify?token=abc", {
      env: {},
      nodeEnv: "development",
      logger: { info: infoSpy },
    });

    expect(infoSpy).toHaveBeenCalledWith(
      {
        module: "auth",
        event: "magic_link_dev_preview",
        url: "http://localhost:3000/verify?token=abc",
      },
      "magic_link_dev_preview",
    );
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain("dev@example.com");
  });

  it("rejects unconfigured SMTP when NODE_ENV is missing or not explicitly development", async () => {
    for (const envValue of [undefined, "", "test", "staging", "production"]) {
      const infoSpy = vi.fn();
      let caught: unknown;
      try {
        await sendMagicLinkEmail("user@example.com", "http://localhost:3000/verify?token=secret", {
          env: envValue === undefined ? {} : { NODE_ENV: envValue },
          logger: { info: infoSpy },
        });
      } catch (error) {
        caught = error;
      }

      expect(isOryxError(caught)).toBe(true);
      expect(infoSpy).not.toHaveBeenCalled();
    }
  });

  it("keeps ordinary createLogger redacting url even when event is magic_link_dev_preview", () => {
    const chunks: string[] = [];
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(String(chunk));
        callback();
      },
    });
    const ordinaryLogger = createLogger({ level: "info", pretty: false, destination });
    ordinaryLogger.info(
      {
        module: "auth",
        event: "magic_link_dev_preview",
        url: "http://localhost:3000/api/auth/magic-link/verify?token=should-redact-01",
      },
      "magic_link_dev_preview",
    );

    const output = chunks.join("");
    expect(output).not.toContain("should-redact-01");
    expect(output).toContain("[REDACTED]");
  });

  it("sends escaped HTML email via SMTP transport when configured", async () => {
    const sendMail = vi.fn(async (_mailOptions: SendMailOptions) => ({ messageId: "msg-1" }));
    const rawUrl = `https://oryx.dev/verify?token=1&next="home"<script>`;

    await sendMagicLinkEmail("owner@example.com", rawUrl, {
      env: {
        EMAIL_HOST: "smtp.example.com",
        EMAIL_PORT: "465",
        EMAIL_FROM: "noreply@example.com",
        EMAIL_PASSWORD: "app-password",
      },
      nodeEnv: "production",
      transport: { sendMail },
    });

    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0]?.[0];
    expect(mail?.from).toBe("noreply@example.com");
    expect(mail?.to).toBe("owner@example.com");
    expect(mail?.html).toContain(escapeHtml(rawUrl));
    expect(mail?.html).not.toContain("<script>");
  });
});
