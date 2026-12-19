import { asc, eq, inArray } from "drizzle-orm";
import {
  createError,
  defineEventHandler,
  getCookie,
  getMethod,
  setHeader,
} from "h3";
import { checkOrigin, jsonBody } from "../../utils/spectra";
import { findAuthSession } from "../../utils/auth";
import { initializeDatabase, withSessionIdentity } from "../../utils/database";
import {
  spectraGithubRepositoryBindings,
  spectraGithubSettings,
  spectraProjects,
} from "../../database/schema";
import { encryptPrivateKey, validatePrivateKey } from "../../github/crypto";
import { githubRepository } from "../../github/repository";

type Binding = { projectId: string; repository: string };

function parseBindings(value: unknown): Binding[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 100)
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid repository bindings",
    });
  const seen = new Set<string>();
  return value.map((binding: unknown) => {
    if (!binding || typeof binding !== "object" || Array.isArray(binding))
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid repository binding",
      });
    const { projectId, repository } = binding as Record<string, unknown>;
    if (
      typeof projectId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        projectId,
      ) ||
      seen.has(projectId.toLowerCase()) ||
      typeof repository !== "string" ||
      !githubRepository(repository)
    )
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid repository binding",
      });
    seen.add(projectId.toLowerCase());
    return { projectId, repository };
  });
}

function id(value: unknown): string {
  if (typeof value !== "string" || !/^[1-9]\d{0,19}$/.test(value)) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid GitHub App or installation ID",
    });
  }
  return value;
}

export default defineEventHandler(async (event) => {
  setHeader(event, "Cache-Control", "no-store");
  const method = getMethod(event);
  if (method !== "GET") checkOrigin(event);
  const { database } = await initializeDatabase();
  const user = await findAuthSession(
    database,
    getCookie(event, "spectra_session") ?? "",
  );
  if (!user)
    throw createError({
      statusCode: 401,
      statusMessage: "Authentication required",
    });
  if (user.role !== "admin")
    throw createError({
      statusCode: 403,
      statusMessage: "Admin access required",
    });
  if (method === "GET") {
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
  }
  if (method === "DELETE") {
    await withSessionIdentity(database, user.id, async (tx) => {
      await tx.delete(spectraGithubSettings);
    });
    return { configured: false };
  }
  if (method === "PUT") {
    const body = await jsonBody(event, 32768);
    const appId = id(body.appId);
    const installationId = id(body.installationId);
    const bindings = parseBindings(body.bindings);
    let encrypted: string | null = null;
    if (body.privateKey !== undefined && body.privateKey !== "") {
      if (typeof body.privateKey !== "string" || body.privateKey.length > 20000)
        throw createError({
          statusCode: 400,
          statusMessage: "Invalid GitHub App private key",
        });
      try {
        validatePrivateKey(body.privateKey);
      } catch {
        throw createError({
          statusCode: 400,
          statusMessage: "Invalid GitHub App private key",
        });
      }
      try {
        encrypted = encryptPrivateKey(body.privateKey);
      } catch {
        throw createError({
          statusCode: 503,
          statusMessage: "GitHub encryption key is not configured",
        });
      }
    }
    return withSessionIdentity(database, user.id, async (tx) => {
      if (encrypted) {
        await tx
          .insert(spectraGithubSettings)
          .values({ appId, installationId, privateKeyEncrypted: encrypted })
          .onConflictDoUpdate({
            target: spectraGithubSettings.singleton,
            set: { appId, installationId, privateKeyEncrypted: encrypted },
          });
      } else {
        const result = await tx
          .update(spectraGithubSettings)
          .set({ appId, installationId })
          .where(eq(spectraGithubSettings.singleton, true))
          .returning({ singleton: spectraGithubSettings.singleton });
        if (!result.length)
          throw createError({
            statusCode: 400,
            statusMessage: "A private key is required",
          });
      }
      if (bindings) {
        const projects = bindings.length
          ? await tx
              .select({ id: spectraProjects.id })
              .from(spectraProjects)
              .where(
                inArray(
                  spectraProjects.id,
                  bindings.map((binding) => binding.projectId),
                ),
              )
          : [];
        if (projects.length !== bindings.length)
          throw createError({
            statusCode: 400,
            statusMessage: "Unknown project in repository bindings",
          });
        await tx.delete(spectraGithubRepositoryBindings);
        if (bindings.length)
          await tx.insert(spectraGithubRepositoryBindings).values(bindings);
      }
      const current = await tx
        .select({
          projectId: spectraGithubRepositoryBindings.projectId,
          repository: spectraGithubRepositoryBindings.repository,
        })
        .from(spectraGithubRepositoryBindings)
        .orderBy(asc(spectraGithubRepositoryBindings.projectId));
      return {
        configured: true,
        appId,
        installationId,
        bindings: current,
      };
    });
  }
  throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
});
