import { asc, eq, inArray } from "drizzle-orm";
import { createError, defineEventHandler } from "h3";
import { z } from "zod";
import {
  spectraGithubRepositoryBindings,
  spectraGithubSettings,
  spectraProjects,
} from "../../database/schema";
import { encryptPrivateKey, validatePrivateKey } from "../../github/crypto";
import { githubRepository } from "../../github/repository";
import { body, uuidSchema, admin, session } from "../../utils/api";
import { withSessionIdentity } from "../../utils/database";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event, true);
  admin(user);
  const data = await body(
    event,
    32768,
    z
      .object({
        appId: z.string().regex(/^[1-9]\d{0,19}$/),
        installationId: z.string().regex(/^[1-9]\d{0,19}$/),
        privateKey: z.string().max(20000).optional(),
        bindings: z
          .array(
            z.object({
              projectId: uuidSchema,
              repository: z
                .string()
                .refine((value) => !!githubRepository(value)),
            }),
          )
          .max(100)
          .optional(),
      })
      .refine(
        (value) =>
          !value.bindings ||
          new Set(
            value.bindings.map((binding) => binding.projectId.toLowerCase()),
          ).size === value.bindings.length,
      ),
  );
  const appId = data.appId;
  const installationId = data.installationId;
  const bindings = data.bindings;
  let encrypted: string | null = null;
  if (data.privateKey !== undefined && data.privateKey !== "") {
    if (typeof data.privateKey !== "string" || data.privateKey.length > 20000)
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid GitHub App private key",
      });
    try {
      validatePrivateKey(data.privateKey);
    } catch {
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid GitHub App private key",
      });
    }
    try {
      encrypted = encryptPrivateKey(data.privateKey);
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
});
