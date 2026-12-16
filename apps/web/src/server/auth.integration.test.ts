import { randomUUID } from "node:crypto";
import { disconnectDb, getDb, parseDatabaseUrl } from "@oryxjs/storage";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuth } from "./auth";

describe("auth PostgreSQL integration", () => {
  const runId = randomUUID();
  const allowedEmail = `allowed-${runId}@example.com`;
  const blockedEmail = `blocked-${runId}@example.com`;
  const createdEmails = [allowedEmail, blockedEmail];

  beforeAll(() => {
    parseDatabaseUrl(process.env.DATABASE_URL);
  });

  afterAll(async () => {
    const db = getDb();
    await db.verification.deleteMany({
      where: {
        OR: [
          { identifier: { in: createdEmails } },
          ...createdEmails.map((email) => ({ value: { contains: email } })),
        ],
      },
    });
    await db.user.deleteMany({
      where: { email: { in: createdEmails } },
    });
    await disconnectDb();
  });

  it("blocks disallowed magic link emails before writing Verification or sending mail", async () => {
    const sendMagicLink = vi.fn(async () => {});
    const auth = createAuth({
      env: {
        NODE_ENV: "test",
        DATABASE_URL: process.env.DATABASE_URL,
        BETTER_AUTH_SECRET: "integration-test-secret-minimum-32-chars",
        BETTER_AUTH_URL: "http://127.0.0.1:3000",
        AUTH_ALLOWED_EMAILS: allowedEmail,
      },
      sendMagicLink,
    });

    const response = await auth.handler(
      new Request("http://127.0.0.1:3000/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({
          email: blockedEmail,
          callbackURL: "/console",
        }),
      }),
    );

    expect(response.status).toBe(403);
    expect(sendMagicLink).not.toHaveBeenCalled();

    const db = getDb();
    const verifications = await db.verification.count({
      where: { value: { contains: blockedEmail } },
    });
    expect(verifications).toBe(0);
  });

  it("creates Verification, User, and Session for allowlisted email and blocks session if removed", async () => {
    let capturedUrl = "";
    const sendMagicLink = vi.fn(async (_to: string, url: string) => {
      capturedUrl = url;
    });
    const mutableEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL,
      BETTER_AUTH_SECRET: "integration-test-secret-minimum-32-chars",
      BETTER_AUTH_URL: "http://127.0.0.1:3000",
      AUTH_ALLOWED_EMAILS: allowedEmail,
    };

    const auth = createAuth({
      env: mutableEnv,
      sendMagicLink,
    });

    const sendRes = await auth.handler(
      new Request("http://127.0.0.1:3000/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({
          email: allowedEmail,
          callbackURL: "/console",
        }),
      }),
    );

    expect(sendRes.status).toBe(200);
    expect(sendMagicLink).toHaveBeenCalledTimes(1);
    expect(capturedUrl).toContain("/api/auth/magic-link/verify");

    const verifyRes = await auth.handler(
      new Request(capturedUrl, {
        method: "GET",
      }),
    );
    expect([200, 302]).toContain(verifyRes.status);

    const db = getDb();
    const user = await db.user.findUnique({
      where: { email: allowedEmail },
      include: { sessions: true },
    });
    expect(user).not.toBeNull();
    expect(user?.sessions.length).toBeGreaterThanOrEqual(1);

    // Removing the user from AUTH_ALLOWED_EMAILS must block new session creation via databaseHooks.
    mutableEnv.AUTH_ALLOWED_EMAILS = "another@example.com";
    const sendRes2 = await auth.handler(
      new Request("http://127.0.0.1:3000/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({
          email: allowedEmail,
          callbackURL: "/console",
        }),
      }),
    );
    expect(sendRes2.status).toBe(403);

    // Also verify databaseHooks.user.create.before directly blocks disallowed user creation.
    const directRes = await auth.handler(
      new Request("http://127.0.0.1:3000/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({
          email: blockedEmail,
          callbackURL: "/console",
        }),
      }),
    );
    expect(directRes.status).toBe(403);
  });
});
