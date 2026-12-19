import {
  createError,
  defineEventHandler,
  getHeader,
  getMethod,
  getQuery,
  getRequestURL,
  setHeader,
  setResponseStatus,
} from "h3";
import { PNG } from "pngjs";
import {
  bootstrap,
  buildJSON,
  checkOrigin,
  checkPassword,
  compare,
  db,
  hash,
  jsonBody,
  overlay,
  png,
  randomUUID,
  requireSession,
  screenshotJSON,
  sessionCookie,
  text,
  token,
} from "../utils/spectra";
import { publishBuildCheck } from "../github/checks";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () =>
  createError({ statusCode: 404, statusMessage: "Not found" });
async function publish(id: string) {
  try {
    await publishBuildCheck(id);
  } catch {
    console.error("Could not publish GitHub check");
  }
}

export default defineEventHandler(async (event) => {
  const path = getRequestURL(event).pathname.replace(/\/+$/, "");
  const method = getMethod(event);
  setHeader(event, "Cache-Control", "no-store");

  if (path === "/api/health" && method === "GET") {
    try {
      await db().query("SELECT 1 FROM spectra_admin LIMIT 1");
      return { ok: true };
    } catch {
      throw createError({
        statusCode: 503,
        statusMessage: "Database unavailable",
      });
    }
  }
  if (method !== "GET" && method !== "HEAD") checkOrigin(event);

  if (path === "/api/auth/login" && method === "POST") {
    const body = await jsonBody(event, 4096);
    const username = text(body.username, "username", 200);
    const password = text(body.password, "password", 1024);
    await bootstrap();
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(1936028773, 1)");
      await client.query(
        "DELETE FROM spectra_login_attempts WHERE attempted_at < now() - interval '10 minutes'",
      );
      const attempts = await client.query(
        "SELECT count(*)::int AS count FROM spectra_login_attempts",
      );
      if (attempts.rows[0].count >= 10) {
        await client.query("COMMIT");
        throw createError({
          statusCode: 429,
          statusMessage: "Too many login attempts",
        });
      }
      await client.query("INSERT INTO spectra_login_attempts DEFAULT VALUES");
      const admin = (
        await client.query(
          "SELECT username, password_hash FROM spectra_admin WHERE singleton = true",
        )
      ).rows[0];
      const valid = await checkPassword(password, admin.password_hash);
      if (!valid || username !== admin.username) {
        await client.query("COMMIT");
        throw createError({
          statusCode: 401,
          statusMessage: "Invalid credentials",
        });
      }
      const value = token();
      await client.query(
        "DELETE FROM spectra_sessions WHERE expires_at <= now()",
      );
      await client.query(
        "INSERT INTO spectra_sessions (token_hash, expires_at) VALUES ($1, now() + interval '7 days')",
        [hash(value)],
      );
      await client.query("DELETE FROM spectra_login_attempts");
      await client.query("COMMIT");
      sessionCookie(event, value, 7 * 24 * 60 * 60);
      return { user: { username: admin.username } };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  if (path === "/api/auth/session" && method === "GET")
    return { user: { username: await requireSession(event) } };
  if (path === "/api/auth/logout" && method === "POST") {
    await requireSession(event);
    const cookie = (await import("h3")).getCookie(event, "spectra_session");
    await db().query("DELETE FROM spectra_sessions WHERE token_hash = $1", [
      hash(cookie!),
    ]);
    sessionCookie(event, "", 0);
    return { ok: true };
  }

  if (path === "/api/builds" && method === "POST") {
    const authorization = getHeader(event, "authorization") ?? "";
    const parts = authorization.split(" ");
    if (
      parts.length !== 2 ||
      parts[0]?.toLowerCase() !== "bearer" ||
      !/^[\w-]{43}$/.test(parts[1] ?? "")
    )
      throw createError({
        statusCode: 401,
        statusMessage: "Invalid project token",
      });
    const project = await db().query(
      "SELECT id FROM spectra_projects WHERE token_hash = $1",
      [hash(parts[1]!)],
    );
    if (!project.rowCount)
      throw createError({
        statusCode: 401,
        statusMessage: "Invalid project token",
      });
    const body = await jsonBody(event, 25_000_000);
    const repository = text(body.repository, "repository");
    const commit = text(body.commit, "commit", 200);
    const branch = text(body.branch, "branch");
    const defaultBranch = text(body.defaultBranch, "defaultBranch");
    const baseBranch =
      body.baseBranch == null || body.baseBranch === ""
        ? defaultBranch
        : text(body.baseBranch, "baseBranch");
    const pullRequest =
      body.pullRequest == null
        ? null
        : text(String(body.pullRequest), "pullRequest", 100);
    if (
      !Array.isArray(body.screenshots) ||
      body.screenshots.length < 1 ||
      body.screenshots.length > 5000
    )
      throw createError({
        statusCode: 400,
        statusMessage: "Expected 1-5000 screenshots",
      });
    const keys = new Set<string>();
    const images = body.screenshots.map((entry: unknown) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry))
        throw createError({
          statusCode: 400,
          statusMessage: "Invalid screenshot",
        });
      const item = entry as Record<string, unknown>;
      const key = text(item.id, "screenshot id", 500);
      const name = text(item.name, "screenshot name", 500);
      if (keys.has(key))
        throw createError({
          statusCode: 400,
          statusMessage: "Duplicate screenshot id",
        });
      keys.add(key);
      const { bytes, image } = png(item.image);
      return { key, name, bytes, width: image.width, height: image.height };
    });
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        project.rows[0].id,
      ]);
      const buildId = randomUUID();
      const build = (
        await client.query(
          "INSERT INTO spectra_builds (id, project_id, repository, commit_sha, branch, base_branch, default_branch, pull_request, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'unchanged') RETURNING *",
          [
            buildId,
            project.rows[0].id,
            repository,
            commit,
            branch,
            baseBranch,
            defaultBranch,
            pullRequest,
          ],
        )
      ).rows[0];
      const screenshots: Record<string, unknown>[] = [];
      for (const item of images) {
        const baselines = await client.query(
          "SELECT id, branch, image, is_deleted FROM spectra_baselines WHERE project_id=$1 AND repository=$2 AND branch = ANY($3::text[]) AND screenshot_key=$4",
          [project.rows[0].id, repository, [defaultBranch, branch], item.key],
        );
        const reference = baselines.rows.find(
          (row) => row.branch === defaultBranch,
        );
        const target = baselines.rows.find((row) => row.branch === branch);
        const effective = target ? target.image : reference?.image;
        const result = compare(PNG.sync.read(item.bytes), effective ?? null);
        const row = (
          await client.query(
            "INSERT INTO spectra_screenshots (id, build_id, screenshot_key, name, status, diff_pixels, diff_percentage, width, height, image, baseline_image, diff_image, reference_baseline_id, target_baseline_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id,name,status,review_status,diff_pixels,diff_percentage,width,height",
            [
              randomUUID(),
              buildId,
              item.key,
              item.name,
              result.status,
              result.diffPixels,
              result.diffPercentage,
              item.width,
              item.height,
              item.bytes,
              effective ?? null,
              result.diff,
              reference?.id ?? null,
              target?.id ?? null,
            ],
          )
        ).rows[0];
        screenshots.push(screenshotJSON(row));
      }
      const missing = await client.query(
        "SELECT * FROM spectra_baselines WHERE project_id=$1 AND repository=$2 AND branch=ANY($3::text[]) AND NOT (screenshot_key = ANY($4::text[])) ORDER BY screenshot_key",
        [project.rows[0].id, repository, [defaultBranch, branch], [...keys]],
      );
      for (const key of new Set<string>(
        missing.rows.map((row) => row.screenshot_key),
      )) {
        const reference = missing.rows.find(
          (row) => row.screenshot_key === key && row.branch === defaultBranch,
        );
        const target = missing.rows.find(
          (row) => row.screenshot_key === key && row.branch === branch,
        );
        const source = target ?? reference;
        if (!source || source.is_deleted) continue;
        const image = PNG.sync.read(source.image);
        const row = (
          await client.query(
            "INSERT INTO spectra_screenshots (id,build_id,screenshot_key,name,status,diff_pixels,diff_percentage,width,height,baseline_image,reference_baseline_id,target_baseline_id) VALUES ($1,$2,$3,$4,'removed',$5,100,$6,$7,$8,$9,$10) RETURNING id,name,status,review_status,diff_pixels,diff_percentage,width,height",
            [
              randomUUID(),
              buildId,
              key,
              source.name,
              image.width * image.height,
              image.width,
              image.height,
              source.image,
              reference?.id ?? null,
              target?.id ?? null,
            ],
          )
        ).rows[0];
        screenshots.push(screenshotJSON(row));
      }
      if (screenshots.some((s) => s.status !== "unchanged")) {
        build.status = "changed";
        build.change_status = "changed";
        await client.query(
          "UPDATE spectra_builds SET status='changed',change_status='changed' WHERE id=$1",
          [buildId],
        );
      }
      if (
        branch === defaultBranch &&
        !screenshots.some((s) => s.status === "removed")
      ) {
        for (const item of images) {
          await client.query(
            "INSERT INTO spectra_baselines (id,project_id,repository,branch,screenshot_key,name,image) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (project_id,repository,branch,screenshot_key) DO UPDATE SET id=EXCLUDED.id,name=EXCLUDED.name,image=EXCLUDED.image,is_deleted=false",
            [
              randomUUID(),
              project.rows[0].id,
              repository,
              branch,
              item.key,
              item.name,
              item.bytes,
            ],
          );
        }
        await client.query(
          "DELETE FROM spectra_baselines WHERE project_id=$1 AND repository=$2 AND branch=$3 AND NOT (screenshot_key = ANY($4::text[]))",
          [project.rows[0].id, repository, branch, [...keys]],
        );
        await client.query(
          "UPDATE spectra_screenshots SET review_status='approved' WHERE build_id=$1",
          [buildId],
        );
        await client.query(
          "UPDATE spectra_builds SET status='approved' WHERE id=$1",
          [buildId],
        );
        build.status = "approved";
        for (const screenshot of screenshots)
          screenshot.reviewStatus = "approved";
      }
      await client.query("COMMIT");
      void publish(buildId);
      setResponseStatus(event, 201);
      return { build: buildJSON(build), screenshots };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  await requireSession(event);

  if (path === "/api/projects" && method === "GET") {
    const result = await db().query(
      'SELECT id,name,created_at AS "createdAt" FROM spectra_projects ORDER BY created_at DESC LIMIT 100',
    );
    return { projects: result.rows };
  }
  if (path === "/api/projects" && method === "POST") {
    const body = await jsonBody(event, 4096);
    const name = text(body.name, "name", 200);
    const value = token();
    const result = await db().query(
      'INSERT INTO spectra_projects (id,name,token_hash) VALUES ($1,$2,$3) RETURNING id,name,created_at AS "createdAt"',
      [randomUUID(), name, hash(value)],
    );
    setResponseStatus(event, 201);
    return { project: result.rows[0], token: value };
  }
  const rotate = /^\/api\/projects\/([^/]+)\/token$/.exec(path);
  if (rotate && method === "POST") {
    if (!uuid.test(rotate[1]!)) throw notFound();
    const value = token();
    const result = await db().query(
      "UPDATE spectra_projects SET token_hash=$1 WHERE id=$2",
      [hash(value), rotate[1]],
    );
    if (!result.rowCount) throw notFound();
    return { token: value };
  }
  if (path === "/api/builds" && method === "GET") {
    const result = await db().query(
      "SELECT * FROM spectra_builds ORDER BY created_at DESC LIMIT 100",
    );
    return { builds: result.rows.map(buildJSON) };
  }
  const detail = /^\/api\/builds\/([^/]+)$/.exec(path);
  if (detail && method === "GET") {
    if (!uuid.test(detail[1]!)) throw notFound();
    const result = await db().query(
      "SELECT * FROM spectra_builds WHERE id=$1",
      [detail[1]],
    );
    if (!result.rowCount) throw notFound();
    const screenshots = await db().query(
      "SELECT id,name,status,review_status,diff_pixels,diff_percentage,width,height FROM spectra_screenshots WHERE build_id=$1 ORDER BY name,id",
      [detail[1]],
    );
    return {
      build: buildJSON(result.rows[0]),
      screenshots: screenshots.rows.map(screenshotJSON),
    };
  }
  const image = /^\/api\/screenshots\/([^/]+)\/image$/.exec(path);
  if (image && method === "GET") {
    if (!uuid.test(image[1]!)) throw notFound();
    const kind = getQuery(event).kind ?? "current";
    if (kind === "overlay") {
      const result = await db().query(
        "SELECT image,baseline_image FROM spectra_screenshots WHERE id=$1",
        [image[1]],
      );
      if (!result.rows[0]?.image || !result.rows[0]?.baseline_image)
        throw notFound();
      setHeader(event, "Content-Type", "image/png");
      setHeader(event, "X-Content-Type-Options", "nosniff");
      return overlay(result.rows[0].image, result.rows[0].baseline_image);
    }
    const column =
      kind === "current"
        ? "image"
        : kind === "baseline"
          ? "baseline_image"
          : kind === "diff"
            ? "diff_image"
            : null;
    if (!column)
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid image kind",
      });
    const result = await db().query(
      `SELECT ${column} AS image FROM spectra_screenshots WHERE id=$1`,
      [image[1]],
    );
    if (!result.rows[0]?.image) throw notFound();
    setHeader(event, "Content-Type", "image/png");
    setHeader(event, "X-Content-Type-Options", "nosniff");
    return result.rows[0].image as Buffer;
  }
  const buildDecision = /^\/api\/builds\/([^/]+)\/(approve|reject)$/.exec(path);
  const screenshotDecision =
    /^\/api\/screenshots\/([^/]+)\/(approve|reject)$/.exec(path);
  if ((buildDecision || screenshotDecision) && method === "POST") {
    const decision = (buildDecision ?? screenshotDecision)!;
    if (!uuid.test(decision[1]!)) throw notFound();
    const approve = decision[2] === "approve";
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      const initial = await client.query(
        buildDecision
          ? "SELECT id,project_id FROM spectra_builds WHERE id=$1"
          : "SELECT b.id,b.project_id FROM spectra_builds b JOIN spectra_screenshots s ON s.build_id=b.id WHERE s.id=$1",
        [decision[1]],
      );
      if (!initial.rowCount) throw notFound();
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        initial.rows[0].project_id,
      ]);
      const build = (
        await client.query(
          "SELECT * FROM spectra_builds WHERE id=$1 FOR UPDATE",
          [initial.rows[0].id],
        )
      ).rows[0];
      const screenshots = await client.query(
        screenshotDecision
          ? "SELECT * FROM spectra_screenshots WHERE build_id=$1 AND id=$2"
          : "SELECT * FROM spectra_screenshots WHERE build_id=$1",
        screenshotDecision ? [build.id, decision[1]] : [build.id],
      );
      const actionable = screenshots.rows.filter(
        (shot) =>
          shot.review_status !== "approved" &&
          (approve || shot.review_status !== "rejected"),
      );
      if (approve && actionable.length) {
        if (buildDecision) {
          const unknown = await client.query(
            "SELECT 1 FROM spectra_baselines b WHERE b.project_id=$1 AND b.repository=$2 AND b.branch=ANY($3::text[]) AND NOT b.is_deleted AND NOT (b.screenshot_key = ANY($4::text[])) AND NOT EXISTS (SELECT 1 FROM spectra_baselines t WHERE t.project_id=b.project_id AND t.repository=b.repository AND t.branch=$5 AND t.screenshot_key=b.screenshot_key AND t.is_deleted) LIMIT 1",
            [
              build.project_id,
              build.repository,
              [build.default_branch, build.branch],
              screenshots.rows.map((shot) => shot.screenshot_key),
              build.branch,
            ],
          );
          if (unknown.rowCount)
            throw createError({
              statusCode: 409,
              statusMessage:
                "Baseline changed since this build; recapture before approval",
            });
        }
        for (const shot of actionable) {
          const current = await client.query(
            "SELECT id,branch FROM spectra_baselines WHERE project_id=$1 AND repository=$2 AND branch=ANY($3::text[]) AND screenshot_key=$4",
            [
              build.project_id,
              build.repository,
              [build.default_branch, build.branch],
              shot.screenshot_key,
            ],
          );
          const ref =
            current.rows.find((row) => row.branch === build.default_branch)
              ?.id ?? null;
          const target =
            current.rows.find((row) => row.branch === build.branch)?.id ?? null;
          if (
            ref !== shot.reference_baseline_id ||
            target !== shot.target_baseline_id
          )
            throw createError({
              statusCode: 409,
              statusMessage:
                "Baseline changed since this build; recapture before approval",
            });
        }
        for (const shot of actionable) {
          if (shot.status === "removed") {
            await client.query(
              "INSERT INTO spectra_baselines (id,project_id,repository,branch,screenshot_key,name,image,is_deleted) VALUES ($1,$2,$3,$4,$5,$6,NULL,true) ON CONFLICT (project_id,repository,branch,screenshot_key) DO UPDATE SET id=EXCLUDED.id,name=EXCLUDED.name,image=NULL,is_deleted=true",
              [
                randomUUID(),
                build.project_id,
                build.repository,
                build.branch,
                shot.screenshot_key,
                shot.name,
              ],
            );
          } else {
            await client.query(
              "INSERT INTO spectra_baselines (id,project_id,repository,branch,screenshot_key,name,image) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (project_id,repository,branch,screenshot_key) DO UPDATE SET id=EXCLUDED.id,name=EXCLUDED.name,image=EXCLUDED.image,is_deleted=false",
              [
                randomUUID(),
                build.project_id,
                build.repository,
                build.branch,
                shot.screenshot_key,
                shot.name,
                shot.image,
              ],
            );
          }
        }
      }
      if (actionable.length)
        await client.query(
          "UPDATE spectra_screenshots SET review_status=$1 WHERE id=ANY($2::uuid[])",
          [
            approve ? "approved" : "rejected",
            actionable.map((shot) => shot.id),
          ],
        );
      const counts = (
        await client.query(
          "SELECT count(*) FILTER (WHERE review_status='pending')::int AS pending, count(*) FILTER (WHERE review_status='rejected')::int AS rejected FROM spectra_screenshots WHERE build_id=$1",
          [build.id],
        )
      ).rows[0];
      build.status = counts.pending
        ? build.change_status
        : counts.rejected
          ? "rejected"
          : "approved";
      await client.query("UPDATE spectra_builds SET status=$1 WHERE id=$2", [
        build.status,
        build.id,
      ]);
      await client.query("COMMIT");
      void publish(build.id);
      return { build: buildJSON(build) };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  throw notFound();
});
