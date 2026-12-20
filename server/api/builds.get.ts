import { desc } from "drizzle-orm";
import { defineEventHandler } from "h3";
import { spectraBuilds } from "../database/schema";
import { withSessionIdentity } from "../utils/database";
import { serializeBuild, session } from "../utils/api";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event);
  return withSessionIdentity(database, user.id, async (tx) => {
    return {
      builds: (
        await tx
          .select()
          .from(spectraBuilds)
          .orderBy(desc(spectraBuilds.createdAt))
          .limit(100)
      ).map(serializeBuild),
    };
  });
});
