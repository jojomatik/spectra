import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { encryptPrivateKey } from "./crypto";

test(
  "publishing requires a matching admin project binding",
  {
    skip: !process.env.SPECTRA_GITHUB_TEST_DATABASE_URL,
  },
  async () => {
    process.env.DATABASE_URL = process.env.SPECTRA_GITHUB_TEST_DATABASE_URL;
    process.env.SPECTRA_GITHUB_ENCRYPTION_KEY =
      randomBytes(32).toString("base64");
    const { db } = await import("../utils/spectra");
    const { publishBuildCheck } = await import("./checks");
    const direct = new pg.Pool({ connectionString: process.env.DATABASE_URL });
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
        await direct.query(
          "UPDATE spectra_builds SET status='approved' WHERE id=$1",
          [buildId],
        );
        return Response.json({ check_runs: [] });
      }
      return Response.json({ id: 123 });
    };
    let insertedSettings = false;
    try {
      await direct.query(
        "INSERT INTO spectra_github_settings (app_id,installation_id,private_key_encrypted) VALUES ('1','2',$1)",
        [encrypted],
      );
      insertedSettings = true;
      await direct.query(
        "INSERT INTO spectra_projects (id,name,token_hash) VALUES ($1,'test',$2)",
        [projectId, randomUUID()],
      );
      await direct.query(
        "INSERT INTO spectra_builds (id,project_id,repository,commit_sha,branch,base_branch,default_branch,status) VALUES ($1,$2,'owner/repo',$3,'branch','main','main','changed')",
        [buildId, projectId, "a".repeat(40)],
      );
      await publishBuildCheck(buildId);
      assert.equal(requests, 0);
      await direct.query(
        "INSERT INTO spectra_github_repository_bindings (project_id,repository) VALUES ($1,'owner/other')",
        [projectId],
      );
      await publishBuildCheck(buildId);
      assert.equal(requests, 0);
      await direct.query(
        "UPDATE spectra_github_repository_bindings SET repository='Owner/Repo' WHERE project_id=$1",
        [projectId],
      );
      await publishBuildCheck(buildId);
      assert.equal(requests, 3);
      const stored = await direct.query(
        "SELECT check_run_id FROM spectra_github_checks WHERE build_id=$1",
        [buildId],
      );
      assert.equal(stored.rows[0].check_run_id, "123");
      globalThis.fetch = async () => new Response("", { status: 503 });
      await assert.rejects(() => publishBuildCheck(buildId));
      const queued = await direct.query(
        "SELECT attempts FROM spectra_github_check_queue WHERE build_id=$1",
        [buildId],
      );
      assert.equal(queued.rows[0].attempts, 1);
      await direct.query(
        "UPDATE spectra_github_check_queue SET next_attempt_at=now() WHERE build_id=$1",
        [buildId],
      );
      globalThis.fetch = async (input) =>
        Response.json(
          String(input).includes("/access_tokens")
            ? { token: "test-token" }
            : { id: 123 },
        );
      const { retryPendingChecks } = await import("./checks");
      await retryPendingChecks();
      assert.equal(
        (
          await direct.query(
            "SELECT 1 FROM spectra_github_check_queue WHERE build_id=$1",
            [buildId],
          )
        ).rowCount,
        0,
      );
    } finally {
      globalThis.fetch = previousFetch;
      await direct.query("DELETE FROM spectra_projects WHERE id=$1", [
        projectId,
      ]);
      if (insertedSettings)
        await direct.query(
          "DELETE FROM spectra_github_settings WHERE singleton=true",
        );
      await direct.end();
      await db().end();
    }
  },
);
