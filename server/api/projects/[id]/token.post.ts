import { eq } from "drizzle-orm";
import { defineEventHandler } from "h3";
import { spectraProjects } from "../../../database/schema";
import { withSessionIdentity } from "../../../utils/database";
import { hash, token } from "../../../utils/spectra";
import { admin, forbidden, notFound, param, session } from "../../../utils/api";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event, true);
  admin(user);
  const id = await param(event);
  return withSessionIdentity(database, user.id, async (tx) => {
    if (user.role !== "admin") throw forbidden();

    const value = token();
    const updated = await tx
      .update(spectraProjects)
      .set({ tokenHash: hash(value) })
      .where(eq(spectraProjects.id, id))
      .returning({ id: spectraProjects.id });
    if (!updated.length) throw notFound();
    return { token: value };
  });
});
