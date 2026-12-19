import { asc, eq } from "drizzle-orm";
import { defineEventHandler } from "h3";
import { spectraBuilds, spectraScreenshots } from "../../database/schema";
import { withSessionIdentity } from "../../utils/database";
import {
  serializeBuild,
  notFound,
  param,
  serializeScreenshot,
  session,
} from "../../utils/api";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event);
  const id = await param(event);
  return withSessionIdentity(database, user.id, async (tx) => {
    const [build] = await tx
      .select()
      .from(spectraBuilds)
      .where(eq(spectraBuilds.id, id));
    if (!build) throw notFound();
    const shots = await tx
      .select()
      .from(spectraScreenshots)
      .where(eq(spectraScreenshots.buildId, build.id))
      .orderBy(asc(spectraScreenshots.name), asc(spectraScreenshots.id));
    return {
      build: serializeBuild(build),
      screenshots: shots.map(serializeScreenshot),
    };
  });
});
