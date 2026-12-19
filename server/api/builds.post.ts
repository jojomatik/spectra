import { and, eq, inArray, notInArray } from "drizzle-orm";
import {
  createError,
  defineEventHandler,
  getHeader,
  setResponseStatus,
} from "h3";
import {
  spectraBaselines,
  spectraBuilds,
  spectraProjects,
  spectraScreenshots,
} from "../database/schema";
import { compare, hash, png, randomUUID, text } from "../utils/spectra";
import {
  body,
  serializeBuild,
  bytes,
  db,
  publish,
  serializeScreenshot,
  textSchema,
} from "../utils/api";
import { z } from "zod";
import { PNG } from "pngjs";

export default defineEventHandler(async (event) => {
  const database = await db(event, true);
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
  const data = await body(
    event,
    25_000_000,
    z.object({
      repository: textSchema(),
      commit: textSchema(200),
      branch: textSchema(),
      defaultBranch: textSchema(),
      baseBranch: z.union([textSchema(), z.literal(""), z.null()]).optional(),
      pullRequest: z.unknown().optional(),
      screenshots: z
        .array(
          z.object({
            id: textSchema(500),
            name: textSchema(500),
            image: z.string(),
          }),
        )
        .min(1)
        .max(5000),
    }),
  );
  const repository = text(data.repository, "repository");
  const commit = text(data.commit, "commit", 200);
  const branch = text(data.branch, "branch");
  const defaultBranch = text(data.defaultBranch, "defaultBranch");
  const baseBranch =
    data.baseBranch == null || data.baseBranch === ""
      ? defaultBranch
      : text(data.baseBranch, "baseBranch");
  const pullRequest =
    data.pullRequest == null
      ? null
      : text(String(data.pullRequest), "pullRequest", 100);
  if (
    !Array.isArray(data.screenshots) ||
    data.screenshots.length < 1 ||
    data.screenshots.length > 5000
  )
    throw createError({
      statusCode: 400,
      statusMessage: "Expected 1-5000 screenshots",
    });
  const keys = new Set<string>();
  const images = data.screenshots.map((entry: unknown) => {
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
        (row) => row.branch === defaultBranch && row.screenshotKey === item.key,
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
    build: serializeBuild(result.build),
    screenshots: result.screenshots.map(serializeScreenshot),
  };
});
