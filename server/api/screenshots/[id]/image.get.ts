import { eq } from "drizzle-orm";
import { createError, defineEventHandler, getQuery, setHeader } from "h3";
import { spectraScreenshots } from "../../../database/schema";
import { withSessionIdentity } from "../../../utils/database";
import { overlay } from "../../../utils/spectra";
import { bytes, notFound, param, session } from "../../../utils/api";
import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event);
  const id = param(event);
  return withSessionIdentity(database, user.id, async (tx) => {
    const result = z
      .object({
        kind: z
          .enum(["current", "baseline", "diff", "overlay"])
          .default("current"),
      })
      .safeParse(getQuery(event));
    if (!result.success)
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid image kind",
      });
    const kind = result.data.kind;
    if (!["current", "baseline", "diff", "overlay"].includes(String(kind)))
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid image kind",
      });
    const [shot] = await tx
      .select()
      .from(spectraScreenshots)
      .where(eq(spectraScreenshots.id, id));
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
  });
});
