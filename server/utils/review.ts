import type { H3Event } from "h3";
import { and, eq, inArray } from "drizzle-orm";
import {
  spectraBaselines,
  spectraBuilds,
  spectraScreenshots,
} from "../database/schema";
import { withSessionIdentity } from "./database";
import { randomUUID } from "./spectra";
import {
  notFound,
  param,
  publish,
  serializeBuild,
  session,
  stale,
} from "./api";

export async function decide(
  event: H3Event,
  kind: "build" | "screenshot",
  action: "approve" | "reject",
) {
  const { database, user } = await session(event, true);
  const id = await param(event);
  const buildDecision = kind === "build" ? ["", id, action] : undefined;
  const screenshotDecision =
    kind === "screenshot" ? ["", id, action] : undefined;
  const outcome = await withSessionIdentity(database, user.id, async (tx) => {
    const decision = (buildDecision ?? screenshotDecision)!;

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
    return { build: serializeBuild(build), publishId: build.id };
  });
  void publish(outcome.publishId);
  return { build: outcome.build };
}
