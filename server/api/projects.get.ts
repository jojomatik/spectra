import { desc } from "drizzle-orm";
import { defineEventHandler } from "h3";
import { spectraProjects } from "../database/schema";
import { withSessionIdentity } from "../utils/database";
import { session } from "../utils/api";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event);
  return withSessionIdentity(database, user.id, async (tx) => {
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
  });
});
