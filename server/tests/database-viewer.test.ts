import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { createApp, toNodeListener } from "h3";
import viewer from "../api/admin/database/index";
import viewerStatus from "../api/admin/database/status.get";
import {
  authUser,
  spectraBuilds,
  spectraProjects,
  spectraScreenshots,
} from "../database/schema";
import { bootstrapAdmin, createAuthUser, loginAccount } from "../utils/auth";
import { initializeDatabase } from "../utils/database";

test("viewer requires an enabled admin session and exposes only bounded metadata", async () => {
  process.env.PGLITE_DATA_DIR = ":memory:";
  process.env.NUXT_PUBLIC_DB_VIEWER = "true";
  const { database, client } = await initializeDatabase();
  await bootstrapAdmin(database, "viewer-admin", "viewer-password-123");
  const admin = await loginAccount(
    database,
    "viewer-admin",
    "viewer-password-123",
  );
  assert.equal(admin.status, "ok");
  if (admin.status !== "ok") throw new Error("Admin login failed");
  await createAuthUser(
    database,
    admin.user.id,
    "viewer-user",
    "viewer-password-456",
  );
  const member = await loginAccount(
    database,
    "viewer-user",
    "viewer-password-456",
  );
  assert.equal(member.status, "ok");
  if (member.status !== "ok") throw new Error("Member login failed");
  const projectId = randomUUID();
  const buildId = randomUUID();
  await database.insert(spectraProjects).values({
    id: projectId,
    name: "x".repeat(400),
    tokenHash: "secret-project-token",
  });
  await database.insert(spectraBuilds).values({
    id: buildId,
    projectId,
    repository: "owner/repo",
    commitSha: "abc",
    branch: "main",
    baseBranch: "main",
    defaultBranch: "main",
    status: "unchanged",
  });
  await database.insert(spectraScreenshots).values({
    id: randomUUID(),
    buildId,
    screenshotKey: "test",
    name: "test",
    status: "added",
    diffPixels: 0,
    diffPercentage: 0,
    width: 1,
    height: 1,
    image: Buffer.from("secret-image-data"),
  });
  const app = createApp();
  app.use("/api/admin/database", viewer);
  const server = createServer(toNodeListener(app)).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/admin/database`;
  const get = (query = "", token?: string, method = "GET") =>
    fetch(base + query, {
      method,
      headers: token ? { cookie: `spectra_session=${token}` } : {},
    });
  try {
    const unauthenticated = await get();
    assert.equal(unauthenticated.status, 401);
    assert.equal(unauthenticated.headers.get("cache-control"), "no-store");
    assert.equal((await get("", member.token)).status, 403);
    assert.equal((await get("", admin.token, "POST")).status, 405);

    const listing = await get("", admin.token);
    assert.equal(listing.status, 200);
    assert.equal(listing.headers.get("cache-control"), "no-store");
    const catalog = (await listing.json()) as { tables: string[] };
    assert.ok(catalog.tables.includes("public.spectra_screenshots"));
    assert.ok(!catalog.tables.includes("auth.session"));
    assert.ok(!catalog.tables.includes("public.spectra_github_settings"));
    for (const query of [
      "?table=auth.session",
      "?table=public.spectra_projects%3Bdrop",
      "?table=public.spectra_projects&limit=51",
      "?limit=0",
      "?offset=10001",
      "?offset=-1",
      "?limit=1&limit=2",
      "?extra=1",
    ])
      assert.equal((await get(query, admin.token)).status, 400, query);

    for (const table of catalog.tables) {
      const response = await get(
        `?table=${encodeURIComponent(table)}&limit=1`,
        admin.token,
      );
      assert.equal(response.status, 200, table);
      const body = await response.text();
      assert.doesNotMatch(
        body,
        /password_hash|token_hash|private_key|baseline_image|diff_image|secret-project-token|secret-image-data/i,
      );
      const data = JSON.parse(body) as {
        rows: Record<string, string>[];
        hasMore: boolean;
      };
      assert.ok(data.rows.length <= 1);
      if (table === "auth.user") assert.equal(data.hasMore, true);
      if (table === "public.spectra_projects")
        assert.equal(data.rows[0]!.name!.length, 256);
    }
    const second = await get("?table=auth.user&limit=1&offset=1", admin.token);
    assert.equal(((await second.json()) as { rows: unknown[] }).rows.length, 1);

    let rateLimited = false;
    for (let i = 0; i < 121; i++) {
      const response = await get("", admin.token);
      if (response.status === 429) {
        assert.equal(response.headers.get("cache-control"), "no-store");
        rateLimited = true;
        break;
      }
      assert.equal(response.status, 200);
    }
    assert.ok(rateLimited);
    await database
      .update(authUser)
      .set({ role: "user" })
      .where(eq(authUser.id, admin.user.id));
    assert.equal((await get("", admin.token)).status, 403);
  } finally {
    server.close();
    await once(server, "close");
    await client.close();
  }
});

test("viewer status matches runtime availability in development and production", async () => {
  const previous = process.env.NUXT_PUBLIC_DB_VIEWER;
  const previousEnvironment = process.env.NODE_ENV;
  delete process.env.NUXT_PUBLIC_DB_VIEWER;
  process.env.NODE_ENV = "production";
  const app = createApp();
  app.use("/api/admin/database/status", viewerStatus);
  app.use("/api/admin/database", viewer);
  const server = createServer(toNodeListener(app)).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const base = `http://127.0.0.1:${address.port}/api/admin/database`;
    for (const [environment, flag, enabled] of [
      ["production", undefined, false],
      ["production", "false", false],
      ["production", "true", true],
      ["development", undefined, true],
      ["development", "false", true],
    ] as const) {
      process.env.NODE_ENV = environment;
      if (flag === undefined) delete process.env.NUXT_PUBLIC_DB_VIEWER;
      else process.env.NUXT_PUBLIC_DB_VIEWER = flag;
      const status = await fetch(`${base}/status`);
      assert.equal(status.headers.get("cache-control"), "no-store");
      assert.deepEqual(await status.json(), { enabled });
      const response = await fetch(base);
      assert.equal(response.status, enabled ? 401 : 404);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
  } finally {
    if (previous !== undefined) process.env.NUXT_PUBLIC_DB_VIEWER = previous;
    else delete process.env.NUXT_PUBLIC_DB_VIEWER;
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
    server.close();
    await once(server, "close");
  }
});
