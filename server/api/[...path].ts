import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import {
  createError,
  defineEventHandler,
  getCookie,
  getHeader,
  getMethod,
  getQuery,
  getRequestURL,
  setHeader,
  setResponseStatus,
} from "h3";
import { PNG } from "pngjs";
import {
  authUser,
  spectraBaselines,
  spectraBuilds,
  spectraProjectMemberships,
  spectraProjects,
  spectraScreenshots,
} from "../database/schema";
import { initializeDatabase, withSessionIdentity } from "../utils/database";
import {
  bootstrapAdmin,
  createAuthUser,
  deleteAuthSession,
  findAuthSession,
  loginAccount,
} from "../utils/auth";
import {
  checkOrigin,
  compare,
  hash,
  jsonBody,
  overlay,
  png,
  randomUUID,
  sessionCookie,
  text,
  token,
} from "../utils/spectra";
import { publishBuildCheck } from "../github/checks";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () =>
  createError({ statusCode: 404, statusMessage: "Not found" });
const forbidden = () =>
  createError({ statusCode: 403, statusMessage: "Admin access required" });
const unauthorized = () =>
  createError({ statusCode: 401, statusMessage: "Authentication required" });
const stale = () =>
  createError({
    statusCode: 409,
    statusMessage:
      "Baseline changed since this build; recapture before approval",
  });
const buildJSON = (build: typeof spectraBuilds.$inferSelect) => ({
  id: build.id,
  projectId: build.projectId,
  repository: build.repository,
  commit: build.commitSha,
  branch: build.branch,
  baseBranch: build.baseBranch,
  defaultBranch: build.defaultBranch,
  pullRequest: build.pullRequest,
  status: build.status,
  changeStatus: build.changeStatus,
  createdAt: build.createdAt,
});
const screenshotJSON = (shot: typeof spectraScreenshots.$inferSelect) => ({
  id: shot.id,
  name: shot.name,
  status: shot.status,
  reviewStatus: shot.reviewStatus,
  diffPixels: shot.diffPixels,
  diffPercentage: shot.diffPercentage,
  width: shot.width,
  height: shot.height,
});
const bytes = (value: Uint8Array | null | undefined) =>
  value ? Buffer.from(value) : null;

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
  const { database } = await initializeDatabase().catch(() => {
    throw createError({
      statusCode: 503,
      statusMessage: "Database unavailable",
    });
  });

  if (path === "/api/health" && method === "GET") {
    try {
      await database.execute(sql`SELECT 1`);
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
    try {
      await bootstrapAdmin(
        database,
        process.env.SPECTRA_ADMIN_USERNAME ?? "",
        process.env.SPECTRA_ADMIN_PASSWORD ?? "",
      );
    } catch {
      throw createError({
        statusCode: 503,
        statusMessage:
          "Admin bootstrap requires a username and a password of 12-1024 characters",
      });
    }
    const result = await loginAccount(database, username, password);
    if (result.status === "rate-limited")
      throw createError({
        statusCode: 429,
        statusMessage: "Too many login attempts",
      });
    if (result.status !== "ok")
      throw createError({
        statusCode: 401,
        statusMessage: "Invalid credentials",
      });
    sessionCookie(event, result.token, 7 * 24 * 60 * 60);
    return { user: result.user };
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
    const tokenHash = hash(parts[1]!);
    const [authorized] = await database
      .select({ id: spectraProjects.id })
      .from(spectraProjects)
      .where(eq(spectraProjects.tokenHash, tokenHash))
      .limit(1);
    if (!authorized)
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
    const result = await database.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: spectraProjects.id })
        .from(spectraProjects)
        .where(eq(spectraProjects.tokenHash, tokenHash))
        .limit(1);
      if (!project)
        throw createError({
          statusCode: 401,
          statusMessage: "Invalid project token",
        });
      const [build] = await tx
        .insert(spectraBuilds)
        .values({
          id: randomUUID(),
          projectId: project.id,
          repository,
          commitSha: commit,
          branch,
          baseBranch,
          defaultBranch,
          pullRequest,
          status: "unchanged",
        })
        .returning();
      const screenshots: (typeof spectraScreenshots.$inferSelect)[] = [];
      const baselines = await tx
        .select()
        .from(spectraBaselines)
        .where(
          and(
            eq(spectraBaselines.projectId, project.id),
            eq(spectraBaselines.repository, repository),
            inArray(spectraBaselines.branch, [defaultBranch, branch]),
          ),
        );
      for (const item of images) {
        const reference = baselines.find(
          (row) =>
            row.branch === defaultBranch && row.screenshotKey === item.key,
        );
        const target = baselines.find(
          (row) => row.branch === branch && row.screenshotKey === item.key,
        );
        const effective = bytes(target ? target.image : reference?.image);
        const comparison = compare(PNG.sync.read(item.bytes), effective);
        const [shot] = await tx
          .insert(spectraScreenshots)
          .values({
            id: randomUUID(),
            buildId: build!.id,
            screenshotKey: item.key,
            name: item.name,
            status: comparison.status,
            diffPixels: comparison.diffPixels,
            diffPercentage: comparison.diffPercentage,
            width: item.width,
            height: item.height,
            image: item.bytes,
            baselineImage: effective,
            diffImage: comparison.diff,
            referenceBaselineId: reference?.id ?? null,
            targetBaselineId: target?.id ?? null,
          })
          .returning();
        screenshots.push(shot!);
      }
      for (const key of new Set(
        baselines
          .filter((row) => !keys.has(row.screenshotKey))
          .map((row) => row.screenshotKey),
      )) {
        const reference = baselines.find(
          (row) => row.screenshotKey === key && row.branch === defaultBranch,
        );
        const target = baselines.find(
          (row) => row.screenshotKey === key && row.branch === branch,
        );
        const source = target ?? reference;
        if (!source || source.isDeleted || !source.image) continue;
        const image = PNG.sync.read(Buffer.from(source.image));
        const [shot] = await tx
          .insert(spectraScreenshots)
          .values({
            id: randomUUID(),
            buildId: build!.id,
            screenshotKey: key,
            name: source.name,
            status: "removed",
            diffPixels: image.width * image.height,
            diffPercentage: 100,
            width: image.width,
            height: image.height,
            baselineImage: source.image,
            referenceBaselineId: reference?.id ?? null,
            targetBaselineId: target?.id ?? null,
          })
          .returning();
        screenshots.push(shot!);
      }
      if (screenshots.some((shot) => shot.status !== "unchanged")) {
        build!.status = "changed";
        build!.changeStatus = "changed";
        await tx
          .update(spectraBuilds)
          .set({ status: "changed", changeStatus: "changed" })
          .where(eq(spectraBuilds.id, build!.id));
      }
      if (
        branch === defaultBranch &&
        !screenshots.some((shot) => shot.status === "removed")
      ) {
        for (const item of images) {
          const values = {
            id: randomUUID(),
            projectId: project.id,
            repository,
            branch,
            screenshotKey: item.key,
            name: item.name,
            image: item.bytes,
          };
          await tx
            .insert(spectraBaselines)
            .values(values)
            .onConflictDoUpdate({
              target: [
                spectraBaselines.projectId,
                spectraBaselines.repository,
                spectraBaselines.branch,
                spectraBaselines.screenshotKey,
              ],
              set: {
                id: values.id,
                name: values.name,
                image: values.image,
                isDeleted: false,
              },
            });
        }
        await tx
          .delete(spectraBaselines)
          .where(
            and(
              eq(spectraBaselines.projectId, project.id),
              eq(spectraBaselines.repository, repository),
              eq(spectraBaselines.branch, branch),
              notInArray(spectraBaselines.screenshotKey, [...keys]),
            ),
          );
        await tx
          .update(spectraScreenshots)
          .set({ reviewStatus: "approved" })
          .where(eq(spectraScreenshots.buildId, build!.id));
        await tx
          .update(spectraBuilds)
          .set({ status: "approved" })
          .where(eq(spectraBuilds.id, build!.id));
        build!.status = "approved";
        for (const shot of screenshots) shot.reviewStatus = "approved";
      }
      return { build: build!, screenshots };
    });
    void publish(result.build.id);
    setResponseStatus(event, 201);
    return {
      build: buildJSON(result.build),
      screenshots: result.screenshots.map(screenshotJSON),
    };
  }

  const cookie = getCookie(event, "spectra_session");
  const user = cookie ? await findAuthSession(database, cookie) : undefined;
  if (!user) throw unauthorized();
  if (path === "/api/auth/session" && method === "GET") return { user };
  if (path === "/api/auth/logout" && method === "POST") {
    await deleteAuthSession(database, cookie!);
    sessionCookie(event, "", 0);
    return { ok: true };
  }
  if (path === "/api/users" && method === "POST") {
    if (user.role !== "admin") throw forbidden();
    const body = await jsonBody(event, 4096);
    const username = text(body.username, "username", 200);
    const password = text(body.password, "password", 1024);
    if (
      password.length < 12 ||
      (body.role !== undefined && body.role !== "user" && body.role !== "admin")
    )
      throw createError({ statusCode: 400, statusMessage: "Invalid user" });
    const created = await createAuthUser(
      database,
      user.id,
      username,
      password,
      body.role === "admin" ? "admin" : "user",
    ).catch((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      if (
        cause &&
        typeof cause === "object" &&
        "code" in cause &&
        cause.code === "23505"
      )
        throw createError({
          statusCode: 409,
          statusMessage: "Username already exists",
        });
      throw error;
    });
    setResponseStatus(event, 201);
    return { user: created };
  }

  const memberRoute = /^\/api\/projects\/([^/]+)\/members$/.exec(path);
  const needsBody =
    (path === "/api/projects" && method === "POST") ||
    (memberRoute && method === "PUT");
  if (needsBody && user.role !== "admin") throw forbidden();
  const body = needsBody
    ? await jsonBody(event, memberRoute ? 64_000 : 4096)
    : undefined;
  const outcome = await withSessionIdentity(database, user.id, async (tx) => {
    if (path === "/api/users" && method === "GET") {
      if (user.role !== "admin") throw forbidden();
      return {
        users: await tx
          .select({
            id: authUser.id,
            username: authUser.username,
            role: authUser.role,
          })
          .from(authUser)
          .orderBy(asc(authUser.username)),
      };
    }
    const members = memberRoute;
    if (members) {
      if (user.role !== "admin") throw forbidden();
      if (!uuid.test(members[1]!)) throw notFound();
      const [project] = await tx
        .select({ id: spectraProjects.id })
        .from(spectraProjects)
        .where(eq(spectraProjects.id, members[1]!));
      if (!project) throw notFound();
      if (method === "GET") {
        const rows = await tx
          .select({
            id: authUser.id,
            username: authUser.username,
            role: authUser.role,
          })
          .from(spectraProjectMemberships)
          .innerJoin(
            authUser,
            eq(authUser.id, spectraProjectMemberships.userId),
          )
          .where(eq(spectraProjectMemberships.projectId, project.id))
          .orderBy(asc(authUser.username));
        return { members: rows };
      }
      if (method === "PUT") {
        if (
          !Array.isArray(body?.userIds) ||
          body.userIds.length > 1000 ||
          body.userIds.some(
            (id: unknown) => typeof id !== "string" || !uuid.test(id),
          )
        )
          throw createError({
            statusCode: 400,
            statusMessage: "Invalid userIds",
          });
        const ids = [
          ...new Set((body.userIds as string[]).map((id) => id.toLowerCase())),
        ];
        const users = ids.length
          ? await tx
              .select({
                id: authUser.id,
                username: authUser.username,
                role: authUser.role,
              })
              .from(authUser)
              .where(inArray(authUser.id, ids))
              .orderBy(asc(authUser.username))
          : [];
        if (users.length !== ids.length) throw notFound();
        await tx
          .delete(spectraProjectMemberships)
          .where(eq(spectraProjectMemberships.projectId, project.id));
        if (ids.length)
          await tx
            .insert(spectraProjectMemberships)
            .values(ids.map((userId) => ({ projectId: project.id, userId })));
        return { members: users };
      }
      throw notFound();
    }
    if (path === "/api/projects" && method === "GET") {
      return {
        projects: await tx
          .select({
            id: spectraProjects.id,
            name: spectraProjects.name,
            createdAt: spectraProjects.createdAt,
          })
          .from(spectraProjects)
          .orderBy(desc(spectraProjects.createdAt))
          .limit(100),
      };
    }
    if (path === "/api/projects" && method === "POST") {
      if (user.role !== "admin") throw forbidden();
      const name = text(body?.name, "name", 200);
      const value = token();
      const [project] = await tx
        .insert(spectraProjects)
        .values({ id: randomUUID(), name, tokenHash: hash(value) })
        .returning({
          id: spectraProjects.id,
          name: spectraProjects.name,
          createdAt: spectraProjects.createdAt,
        });
      setResponseStatus(event, 201);
      return { project, token: value };
    }
    const rotate = /^\/api\/projects\/([^/]+)\/token$/.exec(path);
    if (rotate && method === "POST") {
      if (user.role !== "admin") throw forbidden();
      if (!uuid.test(rotate[1]!)) throw notFound();
      const value = token();
      const updated = await tx
        .update(spectraProjects)
        .set({ tokenHash: hash(value) })
        .where(eq(spectraProjects.id, rotate[1]!))
        .returning({ id: spectraProjects.id });
      if (!updated.length) throw notFound();
      return { token: value };
    }
    if (path === "/api/builds" && method === "GET") {
      return {
        builds: (
          await tx
            .select()
            .from(spectraBuilds)
            .orderBy(desc(spectraBuilds.createdAt))
            .limit(100)
        ).map(buildJSON),
      };
    }
    const detail = /^\/api\/builds\/([^/]+)$/.exec(path);
    if (detail && method === "GET") {
      if (!uuid.test(detail[1]!)) throw notFound();
      const [build] = await tx
        .select()
        .from(spectraBuilds)
        .where(eq(spectraBuilds.id, detail[1]!));
      if (!build) throw notFound();
      const shots = await tx
        .select()
        .from(spectraScreenshots)
        .where(eq(spectraScreenshots.buildId, build.id))
        .orderBy(asc(spectraScreenshots.name), asc(spectraScreenshots.id));
      return {
        build: buildJSON(build),
        screenshots: shots.map(screenshotJSON),
      };
    }
    const image = /^\/api\/screenshots\/([^/]+)\/image$/.exec(path);
    if (image && method === "GET") {
      if (!uuid.test(image[1]!)) throw notFound();
      const kind = getQuery(event).kind ?? "current";
      if (!["current", "baseline", "diff", "overlay"].includes(String(kind)))
        throw createError({
          statusCode: 400,
          statusMessage: "Invalid image kind",
        });
      const [shot] = await tx
        .select()
        .from(spectraScreenshots)
        .where(eq(spectraScreenshots.id, image[1]!));
      if (!shot) throw notFound();
      const current = bytes(shot.image);
      const baseline = bytes(shot.baselineImage);
      const data =
        kind === "current"
          ? current
          : kind === "baseline"
            ? baseline
            : kind === "diff"
              ? bytes(shot.diffImage)
              : current && baseline
                ? overlay(current, baseline)
                : null;
      if (!data) throw notFound();
      setHeader(event, "Content-Type", "image/png");
      setHeader(event, "X-Content-Type-Options", "nosniff");
      return data;
    }
    const buildDecision = /^\/api\/builds\/([^/]+)\/(approve|reject)$/.exec(
      path,
    );
    const screenshotDecision =
      /^\/api\/screenshots\/([^/]+)\/(approve|reject)$/.exec(path);
    if ((buildDecision || screenshotDecision) && method === "POST") {
      const decision = (buildDecision ?? screenshotDecision)!;
      if (!uuid.test(decision[1]!)) throw notFound();
      const approve = decision[2] === "approve";
      const [selectedShot] = screenshotDecision
        ? await tx
            .select()
            .from(spectraScreenshots)
            .where(eq(spectraScreenshots.id, decision[1]!))
        : [];
      const [build] = await tx
        .select()
        .from(spectraBuilds)
        .where(
          eq(
            spectraBuilds.id,
            buildDecision
              ? decision[1]!
              : (selectedShot?.buildId ?? randomUUID()),
          ),
        );
      if (!build) throw notFound();
      const shots = await tx
        .select()
        .from(spectraScreenshots)
        .where(
          screenshotDecision
            ? and(
                eq(spectraScreenshots.buildId, build.id),
                eq(spectraScreenshots.id, decision[1]!),
              )
            : eq(spectraScreenshots.buildId, build.id),
        );
      const actionable = shots.filter(
        (shot) =>
          shot.reviewStatus !== "approved" &&
          (approve || shot.reviewStatus !== "rejected"),
      );
      if (approve && actionable.length) {
        const baselines = await tx
          .select()
          .from(spectraBaselines)
          .where(
            and(
              eq(spectraBaselines.projectId, build.projectId),
              eq(spectraBaselines.repository, build.repository),
              inArray(spectraBaselines.branch, [
                build.defaultBranch,
                build.branch,
              ]),
            ),
          );
        if (
          buildDecision &&
          baselines.some(
            (baseline) =>
              !baseline.isDeleted &&
              !shots.some(
                (shot) => shot.screenshotKey === baseline.screenshotKey,
              ) &&
              !baselines.some(
                (target) =>
                  target.branch === build.branch &&
                  target.screenshotKey === baseline.screenshotKey &&
                  target.isDeleted,
              ),
          )
        )
          throw stale();
        for (const shot of actionable) {
          const reference =
            baselines.find(
              (baseline) =>
                baseline.branch === build.defaultBranch &&
                baseline.screenshotKey === shot.screenshotKey,
            )?.id ?? null;
          const target =
            baselines.find(
              (baseline) =>
                baseline.branch === build.branch &&
                baseline.screenshotKey === shot.screenshotKey,
            )?.id ?? null;
          if (
            reference !== shot.referenceBaselineId ||
            target !== shot.targetBaselineId
          )
            throw stale();
        }
        for (const shot of actionable) {
          const values = {
            id: randomUUID(),
            projectId: build.projectId,
            repository: build.repository,
            branch: build.branch,
            screenshotKey: shot.screenshotKey,
            name: shot.name,
            image: shot.status === "removed" ? null : shot.image,
            isDeleted: shot.status === "removed",
          };
          await tx
            .insert(spectraBaselines)
            .values(values)
            .onConflictDoUpdate({
              target: [
                spectraBaselines.projectId,
                spectraBaselines.repository,
                spectraBaselines.branch,
                spectraBaselines.screenshotKey,
              ],
              set: {
                id: values.id,
                name: values.name,
                image: values.image,
                isDeleted: values.isDeleted,
              },
            });
        }
      }
      if (actionable.length)
        await tx
          .update(spectraScreenshots)
          .set({ reviewStatus: approve ? "approved" : "rejected" })
          .where(
            inArray(
              spectraScreenshots.id,
              actionable.map((shot) => shot.id),
            ),
          );
      const all = await tx
        .select({ reviewStatus: spectraScreenshots.reviewStatus })
        .from(spectraScreenshots)
        .where(eq(spectraScreenshots.buildId, build.id));
      build.status = all.some((shot) => shot.reviewStatus === "pending")
        ? build.changeStatus
        : all.some((shot) => shot.reviewStatus === "rejected")
          ? "rejected"
          : "approved";
      await tx
        .update(spectraBuilds)
        .set({ status: build.status })
        .where(eq(spectraBuilds.id, build.id));
      return { build: buildJSON(build), publishId: build.id };
    }
    throw notFound();
  });
  if ("publishId" in outcome && typeof outcome.publishId === "string") {
    void publish(outcome.publishId);
    return { build: outcome.build };
  }
  return outcome;
});
