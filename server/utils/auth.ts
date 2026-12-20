import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import {
  authSession,
  authUser,
  spectraLoginAttempts,
} from "../database/schema";
import { withSessionIdentity, type Database } from "./database";

const scrypt = promisify(scryptCallback);
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const dummyHash = `${"00".repeat(16)}:${"00".repeat(64)}`;

function validateCredentials(username: string, password: string): void {
  if (
    !username.trim() ||
    username.length > 200 ||
    username.includes("\0") ||
    password.length < 12 ||
    password.length > 1024 ||
    password.includes("\0")
  )
    throw new Error("Invalid username or password");
}

async function passwordHash(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [salt, encoded] = stored.split(":");
  if (!salt || !encoded || !/^[a-f0-9]{128}$/.test(encoded)) return false;
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  return timingSafeEqual(actual, Buffer.from(encoded, "hex"));
}

export async function bootstrapAdmin(
  database: Database,
  username: string,
  password: string,
): Promise<void> {
  if (
    (await database.select({ id: authUser.id }).from(authUser).limit(1)).length
  )
    return;
  validateCredentials(username, password);
  const encoded = await passwordHash(password);
  await database.transaction(async (tx) => {
    if ((await tx.select({ id: authUser.id }).from(authUser).limit(1)).length)
      return;
    await tx
      .insert(authUser)
      .values({ username, passwordHash: encoded, role: "admin" });
  });
}

export async function createAuthUser(
  database: Database,
  administratorId: string,
  username: string,
  password: string,
  role: "admin" | "user" = "user",
) {
  validateCredentials(username, password);
  const encoded = await passwordHash(password);
  return withSessionIdentity(database, administratorId, async (tx) => {
    const [user] = await tx
      .insert(authUser)
      .values({
        username,
        passwordHash: encoded,
        role,
      })
      .returning({
        id: authUser.id,
        username: authUser.username,
        role: authUser.role,
      });
    return user!;
  });
}

export async function loginAccount(
  database: Database,
  username: string,
  password: string,
) {
  if (username.length > 200 || password.length > 1024)
    return { status: "invalid" as const };
  return database.transaction(async (tx) => {
    const now = new Date();
    await tx
      .delete(spectraLoginAttempts)
      .where(
        lte(
          spectraLoginAttempts.attemptedAt,
          new Date(now.getTime() - 10 * 60_000),
        ),
      );
    const [count] = await tx
      .select({ value: sql<number>`count(*)::int` })
      .from(spectraLoginAttempts);
    if (count!.value >= 10) return { status: "rate-limited" as const };
    await tx.insert(spectraLoginAttempts).values({});
    const [user] = await tx
      .select()
      .from(authUser)
      .where(eq(authUser.username, username))
      .limit(1);
    const valid = await verifyPassword(
      password,
      user?.passwordHash ?? dummyHash,
    );
    if (!user || !valid) return { status: "invalid" as const };
    const value = randomBytes(32).toString("base64url");
    await tx.delete(authSession).where(lte(authSession.expiresAt, now));
    await tx.insert(authSession).values({
      userId: user.id,
      tokenHash: digest(value),
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60_000),
    });
    await tx.delete(spectraLoginAttempts);
    return {
      status: "ok" as const,
      token: value,
      user: { id: user.id, username: user.username, role: user.role },
    };
  });
}

export async function findAuthSession(database: Database, token: string) {
  if (!/^[\w-]{43}$/.test(token)) return undefined;
  const [user] = await database
    .select({
      id: authUser.id,
      username: authUser.username,
      role: authUser.role,
    })
    .from(authSession)
    .innerJoin(authUser, eq(authSession.userId, authUser.id))
    .where(
      and(
        eq(authSession.tokenHash, digest(token)),
        gt(authSession.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return user;
}

export async function deleteAuthSession(
  database: Database,
  token: string,
): Promise<void> {
  if (!/^[\w-]{43}$/.test(token)) return;
  await database
    .delete(authSession)
    .where(eq(authSession.tokenHash, digest(token)));
}
