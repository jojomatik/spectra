import { createError, defineEventHandler, getMethod, setHeader } from "h3";
import { db, checkOrigin, jsonBody, requireSession } from "../../utils/spectra";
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
  await requireSession(event);
  if (method === "GET") {
    const result = await db().query(
      "SELECT app_id, installation_id FROM spectra_github_settings WHERE singleton = true",
    );
    const row = result.rows[0];
    const bindings = row
      ? (
          await db().query(
            'SELECT project_id AS "projectId", repository FROM spectra_github_repository_bindings ORDER BY project_id',
          )
        ).rows
      : [];
    return row
      ? {
          configured: true,
          appId: row.app_id,
          installationId: row.installation_id,
          bindings,
        }
      : { configured: false, bindings: [] };
  }
  if (method === "DELETE") {
    await db().query(
      "DELETE FROM spectra_github_settings WHERE singleton = true",
    );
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
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      if (encrypted) {
        await client.query(
          "INSERT INTO spectra_github_settings (singleton,app_id,installation_id,private_key_encrypted) VALUES (true,$1,$2,$3) ON CONFLICT (singleton) DO UPDATE SET app_id=EXCLUDED.app_id, installation_id=EXCLUDED.installation_id, private_key_encrypted=EXCLUDED.private_key_encrypted",
          [appId, installationId, encrypted],
        );
      } else {
        const result = await client.query(
          "UPDATE spectra_github_settings SET app_id=$1, installation_id=$2 WHERE singleton=true",
          [appId, installationId],
        );
        if (!result.rowCount)
          throw createError({
            statusCode: 400,
            statusMessage: "A private key is required",
          });
      }
      if (bindings) {
        const projects = await client.query(
          "SELECT id FROM spectra_projects WHERE id = ANY($1::uuid[]) FOR KEY SHARE",
          [bindings.map((binding) => binding.projectId)],
        );
        if (projects.rowCount !== bindings.length)
          throw createError({
            statusCode: 400,
            statusMessage: "Unknown project in repository bindings",
          });
        await client.query("DELETE FROM spectra_github_repository_bindings");
        for (const binding of bindings) {
          await client.query(
            "INSERT INTO spectra_github_repository_bindings (project_id,repository) VALUES ($1,$2)",
            [binding.projectId, binding.repository],
          );
        }
      }
      const current = await client.query(
        'SELECT project_id AS "projectId", repository FROM spectra_github_repository_bindings ORDER BY project_id',
      );
      await client.query("COMMIT");
      return {
        configured: true,
        appId,
        installationId,
        bindings: current.rows,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
});
