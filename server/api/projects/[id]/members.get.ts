import { asc, eq } from "drizzle-orm";
import { defineEventHandler } from "h3";
import {
  authUser,
  spectraProjectMemberships,
  spectraProjects,
} from "../../../database/schema";
import { withSessionIdentity } from "../../../utils/database";
import { admin, forbidden, notFound, param, session } from "../../../utils/api";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event);
  admin(user);
  const id = await param(event);
  return withSessionIdentity(database, user.id, async (tx) => {
    if (user.role !== "admin") throw forbidden();

    const [project] = await tx
      .select({ id: spectraProjects.id })
      .from(spectraProjects)
      .where(eq(spectraProjects.id, id));
    if (!project) throw notFound();
    const rows = await tx
      .select({
        id: authUser.id,
        username: authUser.username,
        role: authUser.role,
      })
      .from(spectraProjectMemberships)
      .innerJoin(authUser, eq(authUser.id, spectraProjectMemberships.userId))
      .where(eq(spectraProjectMemberships.projectId, project.id))
      .orderBy(asc(authUser.username));
    return { members: rows };
  });
});
