import { asc } from "drizzle-orm";
import {
  spectraGithubRepositoryBindings,
  spectraGithubSettings,
} from "../../database/schema";
import { defineEventHandler } from "h3";
import { admin, session } from "../../utils/api";
import { withSessionIdentity } from "../../utils/database";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event);
  admin(user);
  return withSessionIdentity(database, user.id, async (tx) => {
    const [row] = await tx
      .select({
        appId: spectraGithubSettings.appId,
        installationId: spectraGithubSettings.installationId,
      })
      .from(spectraGithubSettings);
    const bindings = row
      ? await tx
          .select({
            projectId: spectraGithubRepositoryBindings.projectId,
            repository: spectraGithubRepositoryBindings.repository,
          })
          .from(spectraGithubRepositoryBindings)
          .orderBy(asc(spectraGithubRepositoryBindings.projectId))
      : [];
    return row
      ? { configured: true, ...row, bindings }
      : { configured: false, bindings: [] };
  });
});
