import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectDb, getDb, Prisma, parseDatabaseUrl } from "./index.js";

describe("storage PostgreSQL integration", () => {
  const runId = randomUUID();
  const createdUserEmails = new Set<string>();
  const createdVerificationIds = new Set<string>();

  beforeAll(() => {
    // Require an explicit PostgreSQL connection string for integration tests.
    parseDatabaseUrl(process.env.DATABASE_URL);
  });

  afterAll(async () => {
    const db = getDb();
    if (createdUserEmails.size > 0) {
      await db.user.deleteMany({
        where: { email: { in: [...createdUserEmails] } },
      });
    }
    if (createdVerificationIds.size > 0) {
      await db.verification.deleteMany({
        where: { id: { in: [...createdVerificationIds] } },
      });
    }
    await disconnectDb();
  });

  it("persists User, Session, Account, and Verification with expected defaults and relations", async () => {
    const db = getDb();
    const email = `integration-${runId}@example.com`;
    createdUserEmails.add(email);

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const user = await db.user.create({
      data: {
        name: "Integration Tester",
        email,
        sessions: {
          create: {
            token: `session-token-${runId}`,
            expiresAt,
            ipAddress: "127.0.0.1",
            userAgent: "vitest-integration",
          },
        },
        accounts: {
          create: {
            accountId: `gh-${runId}`,
            providerId: "github",
            scope: "read:user user:email",
          },
        },
      },
      include: {
        sessions: true,
        accounts: true,
      },
    });

    expect(user.id.length).toBeGreaterThan(0);
    expect(user.emailVerified).toBe(false);
    expect(user.sessions).toHaveLength(1);
    expect(user.sessions[0]?.token).toBe(`session-token-${runId}`);
    expect(user.accounts).toHaveLength(1);
    expect(user.accounts[0]?.providerId).toBe("github");

    const verification = await db.verification.create({
      data: {
        identifier: email,
        value: `verify-${runId}`,
        expiresAt,
      },
    });
    createdVerificationIds.add(verification.id);

    const foundVerification = await db.verification.findUnique({
      where: { id: verification.id },
    });
    expect(foundVerification?.identifier).toBe(email);
    expect(foundVerification?.value).toBe(`verify-${runId}`);
  });

  it("enforces unique constraints on User.email and Session.token", async () => {
    const db = getDb();
    const email = `unique-${runId}@example.com`;
    createdUserEmails.add(email);

    const user = await db.user.create({
      data: {
        name: "Unique Owner",
        email,
      },
    });

    try {
      await db.user.create({
        data: {
          name: "Duplicate Email User",
          email,
        },
      });
      expect.unreachable("Expected duplicate User.email to reject with P2002");
    } catch (error) {
      expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        expect(error.code).toBe("P2002");
      }
    }

    const token = `dup-token-${runId}`;
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await db.session.create({
      data: {
        userId: user.id,
        token,
        expiresAt,
      },
    });

    try {
      await db.session.create({
        data: {
          userId: user.id,
          token,
          expiresAt,
        },
      });
      expect.unreachable("Expected duplicate Session.token to reject with P2002");
    } catch (error) {
      expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        expect(error.code).toBe("P2002");
      }
    }
  });

  it("cascades User deletion to Session and Account while keeping Verification independent", async () => {
    const db = getDb();
    const email = `cascade-${runId}@example.com`;
    createdUserEmails.add(email);

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const user = await db.user.create({
      data: {
        name: "Cascade User",
        email,
        sessions: {
          create: {
            token: `cascade-token-${runId}`,
            expiresAt,
          },
        },
        accounts: {
          create: {
            accountId: `cascade-gh-${runId}`,
            providerId: "github",
          },
        },
      },
    });

    const verification = await db.verification.create({
      data: {
        identifier: email,
        value: `cascade-verify-${runId}`,
        expiresAt,
      },
    });
    createdVerificationIds.add(verification.id);

    await db.user.delete({ where: { id: user.id } });

    const remainingSessions = await db.session.count({ where: { userId: user.id } });
    const remainingAccounts = await db.account.count({ where: { userId: user.id } });
    const remainingVerification = await db.verification.findUnique({
      where: { id: verification.id },
    });

    expect(remainingSessions).toBe(0);
    expect(remainingAccounts).toBe(0);
    expect(remainingVerification).not.toBeNull();
  });

  it("reconnects cleanly after disconnectDb()", async () => {
    await disconnectDb();
    const db = getDb();
    const count = await db.user.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });
});
