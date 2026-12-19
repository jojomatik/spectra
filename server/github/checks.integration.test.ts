import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import {
  spectraBuilds,
  spectraGithubCheckQueue,
  spectraGithubChecks,
  spectraGithubRepositoryBindings,
  spectraGithubSettings,
  spectraProjects,
} from "../database/schema";
import { initializeDatabase } from "../utils/database";
import { encryptPrivateKey } from "./crypto";
import { publishBuildCheck, retryPendingChecks } from "./checks";

test("publishing requires a matching project binding and retries failures", async () => {
  process.env.PGLITE_DATA_DIR = ":memory:";
  process.env.SPECTRA_GITHUB_ENCRYPTION_KEY =
    randomBytes(32).toString("base64");
  const { database, client } = await initializeDatabase();
  const projectId = randomUUID();
  const buildId = randomUUID();
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const encrypted = encryptPrivateKey(
    privateKey.export({ type: "pkcs1", format: "pem" }).toString(),
  );
  const previousFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async (input, init) => {
    requests++;
    if (String(input).includes("/access_tokens"))
      return Response.json({ token: "test-token" });
    if (init!.method === "GET") {
      await database
        .update(spectraBuilds)
        .set({ status: "approved" })
        .where(eq(spectraBuilds.id, buildId));
      return Response.json({ check_runs: [] });
    }
    return Response.json({ id: 123 });
  };
  try {
    await database.insert(spectraGithubSettings).values({
      appId: "1",
      installationId: "2",
      privateKeyEncrypted: encrypted,
    });
    await database.insert(spectraProjects).values({
      id: projectId,
      name: "test",
      tokenHash: randomUUID(),
    });
    await database.insert(spectraBuilds).values({
      id: buildId,
      projectId,
      repository: "owner/repo",
      commitSha: "a".repeat(40),
      branch: "branch",
      baseBranch: "main",
      defaultBranch: "main",
      status: "changed",
    });
    await publishBuildCheck(buildId);
    assert.equal(requests, 0);
    await database.insert(spectraGithubRepositoryBindings).values({
      projectId,
      repository: "owner/other",
    });
    await publishBuildCheck(buildId);
    assert.equal(requests, 0);
    await database
      .update(spectraGithubRepositoryBindings)
      .set({ repository: "Owner/Repo" })
      .where(eq(spectraGithubRepositoryBindings.projectId, projectId));
    await publishBuildCheck(buildId);
    assert.equal(requests, 3);
    const [stored] = await database
      .select()
      .from(spectraGithubChecks)
      .where(eq(spectraGithubChecks.buildId, buildId));
    assert.equal(stored?.checkRunId, "123");
    globalThis.fetch = async () => new Response("", { status: 503 });
    await assert.rejects(() => publishBuildCheck(buildId));
    const [queued] = await database.select().from(spectraGithubCheckQueue);
    assert.equal(queued?.attempts, 1);
    await database
      .update(spectraGithubCheckQueue)
      .set({ nextAttemptAt: new Date(0) })
      .where(eq(spectraGithubCheckQueue.buildId, buildId));
    globalThis.fetch = async (input) =>
      Response.json(
        String(input).includes("/access_tokens")
          ? { token: "test-token" }
          : { id: 123 },
      );
    await retryPendingChecks();
    assert.equal(
      (await database.select().from(spectraGithubCheckQueue)).length,
      0,
    );

    let unblock!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    let calls = 0;
    globalThis.fetch = async (input) => {
      calls++;
      if (String(input).includes("/access_tokens")) {
        started();
        await gate;
        return Response.json({ token: "test-token" });
      }
      return Response.json({ id: 123 });
    };
    const first = publishBuildCheck(buildId);
    await waiting;
    await publishBuildCheck(buildId);
    unblock();
    await first;
    assert.equal(calls, 2);
    assert.equal(
      (await database.select().from(spectraGithubCheckQueue)).length,
      1,
    );
    await retryPendingChecks();
    assert.equal(calls, 4);
    assert.equal(
      (await database.select().from(spectraGithubCheckQueue)).length,
      0,
    );
  } finally {
    globalThis.fetch = previousFetch;
    await client.close();
  }
});
