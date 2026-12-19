import { asc } from "drizzle-orm";
import { defineEventHandler } from "h3";
import { authUser } from "../database/schema";
import { withSessionIdentity } from "../utils/database";
import { forbidden, session } from "../utils/api";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event);
  return withSessionIdentity(database, user.id, async (tx) => {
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
  });
});
