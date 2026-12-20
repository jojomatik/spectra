import { asc, eq, inArray } from "drizzle-orm";
import { defineEventHandler } from "h3";
import {
  authUser,
  spectraProjectMemberships,
  spectraProjects,
} from "../../../database/schema";
import { withSessionIdentity } from "../../../utils/database";
import {
  admin,
  body,
  forbidden,
  notFound,
  param,
  session,
  uuidSchema,
} from "../../../utils/api";
import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event, true);
  admin(user);
  const id = await param(event);
  const data = await body(
    event,
    64000,
    z.object({ userIds: z.array(uuidSchema).max(1000) }),
  );
  return withSessionIdentity(database, user.id, async (tx) => {
    if (user.role !== "admin") throw forbidden();

    const [project] = await tx
      .select({ id: spectraProjects.id })
      .from(spectraProjects)
      .where(eq(spectraProjects.id, id));
    if (!project) throw notFound();
    const ids = [
      ...new Set((data.userIds as string[]).map((id) => id.toLowerCase())),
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
  });
});
