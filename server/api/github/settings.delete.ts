import { spectraGithubSettings } from "../../database/schema";
import { defineEventHandler } from "h3";
import { admin, session } from "../../utils/api";
import { withSessionIdentity } from "../../utils/database";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event, true);
  admin(user);
  await withSessionIdentity(database, user.id, async (tx) => {
    await tx.delete(spectraGithubSettings);
  });
  return { configured: false };
});
