import { defineEventHandler, setResponseStatus } from "h3";
import { spectraProjects } from "../database/schema";
import { withSessionIdentity } from "../utils/database";
import { hash, randomUUID, text, token } from "../utils/spectra";
import { admin, body, forbidden, session, textSchema } from "../utils/api";
import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event, true);
  admin(user);
  const data = await body(event, 4096, z.object({ name: textSchema(200) }));
  return withSessionIdentity(database, user.id, async (tx) => {
    if (user.role !== "admin") throw forbidden();
    const name = text(data.name, "name", 200);
    const value = token();
    const [project] = await tx
      .insert(spectraProjects)
      .values({ id: randomUUID(), name, tokenHash: hash(value) })
      .returning({
        id: spectraProjects.id,
        name: spectraProjects.name,
        createdAt: spectraProjects.createdAt,
      });
    setResponseStatus(event, 201);
    return { project, token: value };
  });
});
