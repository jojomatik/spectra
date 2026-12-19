import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createDatabase, withSessionIdentity } from "../utils/database";

test("application role enforces membership and transaction-local identity", async () => {
  const { client, database } = await createDatabase(null);
  const [admin, member, other, visible, hidden, visibleBuild, hiddenBuild] =
    Array.from({ length: 7 }, () => randomUUID()) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
  try {
    await client.query(
      `INSERT INTO auth."user" (id, username, password_hash, role)
       VALUES ($1, 'admin', 'secret', 'admin'), ($2, 'member', 'secret', 'user'),
              ($3, 'other', 'secret', 'user')`,
      [admin, member, other],
    );
    await client.query(
      `INSERT INTO spectra_projects (id, name, token_hash)
       VALUES ($1, 'visible', 'secret-1'), ($2, 'hidden', 'secret-2')`,
      [visible, hidden],
    );
    await client.query(
      "INSERT INTO spectra_project_memberships (project_id, user_id) VALUES ($1, $2)",
      [visible, member],
    );
    await client.query(
      `INSERT INTO spectra_builds
       (id, project_id, repository, commit_sha, branch, base_branch, default_branch, status)
       VALUES ($1, $2, 'repo', 'commit', 'main', 'main', 'main', 'changed'),
              ($3, $4, 'repo', 'commit', 'main', 'main', 'main', 'changed')`,
      [visibleBuild, visible, hiddenBuild, hidden],
    );
    await client.query(
      `INSERT INTO spectra_screenshots
       (id, build_id, screenshot_key, name, status, diff_pixels, diff_percentage, width, height)
       VALUES ($1, $2, 'one', 'one', 'added', 0, 0, 1, 1),
              ($3, $4, 'two', 'two', 'added', 0, 0, 1, 1)`,
      [randomUUID(), visibleBuild, randomUUID(), hiddenBuild],
    );
    await client.query(
      `INSERT INTO spectra_baselines
       (id, project_id, repository, branch, screenshot_key, name, image)
       VALUES ($1, $2, 'repo', 'main', 'one', 'one', decode('01', 'hex')),
              ($3, $4, 'repo', 'main', 'two', 'two', decode('02', 'hex'))`,
      [randomUUID(), visible, randomUUID(), hidden],
    );
    await withSessionIdentity(database, member, async (tx) => {
      await tx.execute(
        sql`SELECT set_config('request.jwt.claim.role', 'admin', true)`,
      );
      const identity = await tx.execute<{ role: string; admin: boolean }>(
        sql`SELECT auth.role() AS role, auth.is_admin() AS admin`,
      );
      assert.deepEqual(identity.rows[0], { role: "user", admin: false });
      const projects = await tx.execute<{ id: string }>(
        sql`SELECT id FROM spectra_projects`,
      );
      assert.deepEqual(
        projects.rows.map((row) => row.id),
        [visible],
      );
      const builds = await tx.execute<{ id: string }>(
        sql`SELECT id FROM spectra_builds`,
      );
      assert.deepEqual(
        builds.rows.map((row) => row.id),
        [visibleBuild],
      );
      const updated = await tx.execute<{ id: string }>(
        sql`UPDATE spectra_builds SET status = 'approved' RETURNING id`,
      );
      assert.deepEqual(
        updated.rows.map((row) => row.id),
        [visibleBuild],
      );
      const screenshots = await tx.execute<{ build_id: string }>(
        sql`UPDATE spectra_screenshots SET review_status = 'approved' RETURNING build_id`,
      );
      assert.deepEqual(
        screenshots.rows.map((row) => row.build_id),
        [visibleBuild],
      );
      const baselines = await tx.execute<{ project_id: string }>(
        sql`SELECT project_id FROM spectra_baselines`,
      );
      assert.deepEqual(
        baselines.rows.map((row) => row.project_id),
        [visible],
      );
      const users = await tx.execute<{ id: string }>(
        sql`SELECT id FROM auth."user"`,
      );
      assert.deepEqual(
        users.rows.map((row) => row.id),
        [member],
      );
    });
    await assert.rejects(
      withSessionIdentity(database, member, (tx) =>
        tx.execute(sql`SELECT token_hash FROM spectra_projects`),
      ),
    );
    await assert.rejects(
      withSessionIdentity(database, member, (tx) =>
        tx.execute(sql`SELECT password_hash FROM auth."user"`),
      ),
    );
    await assert.rejects(
      withSessionIdentity(database, member, (tx) =>
        tx.execute(
          sql`INSERT INTO spectra_project_memberships (project_id, user_id) VALUES (${hidden}, ${member})`,
        ),
      ),
    );
    await assert.rejects(
      withSessionIdentity(database, member, (tx) =>
        tx.execute(
          sql`UPDATE spectra_builds SET project_id = ${hidden} WHERE id = ${visibleBuild}`,
        ),
      ),
    );
    await assert.rejects(
      withSessionIdentity(database, member, (tx) =>
        tx.execute(sql`INSERT INTO spectra_screenshots
        (id, build_id, screenshot_key, name, status, diff_pixels, diff_percentage, width, height)
        VALUES (${randomUUID()}, ${hiddenBuild}, 'bad', 'bad', 'added', 0, 0, 1, 1)`),
      ),
    );
    await withSessionIdentity(database, other, async (tx) => {
      const projects = await tx.execute(sql`SELECT id FROM spectra_projects`);
      assert.equal(projects.rows.length, 0);
    });
    await withSessionIdentity(database, admin, async (tx) => {
      const projects = await tx.execute(sql`SELECT id FROM spectra_projects`);
      assert.equal(projects.rows.length, 2);
      const builds = await tx.execute(sql`SELECT id FROM spectra_builds`);
      assert.equal(builds.rows.length, 2);
    });
    const identity = await client.query<{ uid: string | null; role: string }>(
      "SELECT auth.uid() AS uid, current_user AS role",
    );
    assert.equal(identity.rows[0]?.uid, null);
    assert.notEqual(identity.rows[0]?.role, "spectra_app");
    const role = await client.query<{ rolcanlogin: boolean }>(
      "SELECT rolcanlogin FROM pg_roles WHERE rolname = 'spectra_app'",
    );
    assert.equal(role.rows[0]?.rolcanlogin, false);
  } finally {
    await client.close();
  }
});
