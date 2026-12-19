import {
  createError,
  getCookie,
  getHeader,
  getValidatedRouterParams,
  readValidatedBody,
  setHeader,
} from "h3";
import type { H3Event } from "h3";
import { z } from "zod";
import type { spectraBuilds, spectraScreenshots } from "../database/schema";
import { initializeDatabase } from "./database";
import { findAuthSession } from "./auth";
import { checkOrigin } from "./spectra";
import { publishBuildCheck } from "../github/checks";

export const notFound = () =>
  createError({ statusCode: 404, statusMessage: "Not found" });
export const forbidden = () =>
  createError({ statusCode: 403, statusMessage: "Admin access required" });
export const unauthorized = () =>
  createError({ statusCode: 401, statusMessage: "Authentication required" });
export const stale = () =>
  createError({
    statusCode: 409,
    statusMessage:
      "Baseline changed since this build; recapture before approval",
  });
export const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
export const textSchema = (max = 500) =>
  z
    .string()
    .max(max)
    .refine((value) => !!value.trim() && !value.includes("\0"));
export async function param(event: H3Event, name = "id") {
  try {
    const schema = z.object({ [name]: uuidSchema });
    const parsed = await getValidatedRouterParams(event, (value: unknown) => {
      const result = schema.safeParse(value);
      return result.success ? result.data : false;
    });
    return parsed[name];
  } catch {
    throw notFound();
  }
}
export async function body<T extends z.ZodType>(
  event: H3Event,
  maxBytes: number,
  schema: T,
): Promise<z.output<T>> {
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      getHeader(event, "content-type") ?? "",
    )
  )
    throw createError({
      statusCode: 415,
      statusMessage: "Expected application/json",
    });
  const declared = Number(getHeader(event, "content-length") ?? 0);
  if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes)
    throw createError({ statusCode: 413, statusMessage: "Request too large" });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of event.node.req) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += data.length;
    if (size > maxBytes)
      throw createError({
        statusCode: 413,
        statusMessage: "Request too large",
      });
    chunks.push(data);
  }
  // H3 reuses this cached raw body when readValidatedBody parses it.
  (event.node.req as unknown as Record<symbol, Buffer>)[
    Symbol.for("h3RawBody")
  ] = Buffer.concat(chunks);

  let invalidObject = false;
  try {
    return await readValidatedBody(event, async (value: unknown) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        invalidObject = true;
        return false;
      }
      const result = await schema.safeParseAsync(value);
      return result.success ? result.data : false;
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Invalid JSON body")
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid JSON object",
      });
    if (
      error instanceof Error &&
      (error as Error & { status?: number; statusCode?: number }).statusCode ===
        400
    )
      throw createError({
        statusCode: 400,
        statusMessage: invalidObject
          ? "Invalid JSON object"
          : "Invalid request body",
      });
    throw error;
  }
}
export async function db(event: H3Event, origin = false) {
  setHeader(event, "Cache-Control", "no-store");
  const result = await initializeDatabase().catch(() => {
    throw createError({
      statusCode: 503,
      statusMessage: "Database unavailable",
    });
  });
  if (origin) checkOrigin(event);
  return result.database;
}
export async function session(event: H3Event, origin = false) {
  const database = await db(event, origin);
  const cookie = getCookie(event, "spectra_session");
  const user = cookie ? await findAuthSession(database, cookie) : undefined;
  if (!user) throw unauthorized();
  return { database, user, cookie: cookie! };
}
export function admin(user: { role: string }) {
  if (user.role !== "admin") throw forbidden();
}
export const serializeBuild = (build: typeof spectraBuilds.$inferSelect) => ({
  id: build.id,
  projectId: build.projectId,
  repository: build.repository,
  commit: build.commitSha,
  branch: build.branch,
  baseBranch: build.baseBranch,
  defaultBranch: build.defaultBranch,
  pullRequest: build.pullRequest,
  status: build.status,
  changeStatus: build.changeStatus,
  createdAt: build.createdAt,
});
export const serializeScreenshot = (
  shot: typeof spectraScreenshots.$inferSelect,
) => ({
  id: shot.id,
  name: shot.name,
  status: shot.status,
  reviewStatus: shot.reviewStatus,
  diffPixels: shot.diffPixels,
  diffPercentage: shot.diffPercentage,
  width: shot.width,
  height: shot.height,
});
export const bytes = (value: Uint8Array | null | undefined) =>
  value ? Buffer.from(value) : null;
export async function publish(id: string) {
  try {
    await publishBuildCheck(id);
  } catch {
    console.error("Could not publish GitHub check");
  }
}
