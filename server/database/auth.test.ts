import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { authSession, authUser } from "./schema";
import {
  bootstrapAdmin,
  createAuthUser,
  deleteAuthSession,
  findAuthSession,
  loginAccount,
} from "../utils/auth";
import { createDatabase } from "../utils/database";

test("bootstrap, account creation and hashed independent sessions", async () => {
  const { database, client } = await createDatabase(null);
  try {
    await bootstrapAdmin(database, "admin", "admin-password-123");
    await bootstrapAdmin(database, "", "");
    const [admin] = await database.select().from(authUser);
    assert.equal(admin?.role, "admin");
    assert.notEqual(admin?.passwordHash, "admin-password-123");
    const member = await createAuthUser(
      database,
      admin!.id,
      "member",
      "member-password-123",
    );
    await assert.rejects(
      createAuthUser(
        database,
        member.id,
        "intruder",
        "intruder-password-123",
        "admin",
      ),
    );
    assert.equal(
      (await loginAccount(database, "member", "wrong")).status,
      "invalid",
    );
    const adminLogin = await loginAccount(
      database,
      "admin",
      "admin-password-123",
    );
    const memberLogin = await loginAccount(
      database,
      "member",
      "member-password-123",
    );
    assert.equal(adminLogin.status, "ok");
    assert.equal(memberLogin.status, "ok");
    if (adminLogin.status !== "ok" || memberLogin.status !== "ok") return;
    assert.equal(
      (await findAuthSession(database, adminLogin.token))?.role,
      "admin",
    );
    assert.equal(
      (await findAuthSession(database, memberLogin.token))?.id,
      member.id,
    );
    const stored = await database.select().from(authSession);
    assert.equal(stored.length, 2);
    assert.ok(
      stored.every(
        (row) =>
          row.tokenHash !== memberLogin.token &&
          row.tokenHash !== adminLogin.token,
      ),
    );
    await deleteAuthSession(database, memberLogin.token);
    assert.equal(await findAuthSession(database, memberLogin.token), undefined);
    assert.ok(await findAuthSession(database, adminLogin.token));
    await database
      .update(authUser)
      .set({ role: "user" })
      .where(eq(authUser.id, admin!.id));
    assert.equal(
      (await findAuthSession(database, adminLogin.token))?.role,
      "user",
    );
    await database
      .update(authSession)
      .set({ expiresAt: new Date(0) })
      .where(eq(authSession.userId, admin!.id));
    assert.equal(await findAuthSession(database, adminLogin.token), undefined);
  } finally {
    await client.close();
  }
});

test("login attempts are persisted even after failed authentication", async () => {
  const { database, client } = await createDatabase(null);
  try {
    await bootstrapAdmin(database, "admin", "admin-password-123");
    for (let i = 0; i < 10; i++)
      assert.equal(
        (await loginAccount(database, "admin", "incorrect")).status,
        "invalid",
      );
    assert.equal(
      (await loginAccount(database, "admin", "admin-password-123")).status,
      "rate-limited",
    );
  } finally {
    await client.close();
  }
});
