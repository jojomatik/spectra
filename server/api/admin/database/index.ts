import { sql } from "drizzle-orm";
import {
  createError,
  defineEventHandler,
  getCookie,
  getMethod,
  getValidatedQuery,
  setHeader,
} from "h3";
import { z } from "zod";
import { findAuthSession } from "../../../utils/auth";
import {
  initializeDatabase,
  withSessionIdentity,
} from "../../../utils/database";
import { isDatabaseViewerEnabled } from "../../../utils/database-viewer";

// Only these columns can be selected; new schema columns are never exposed by default.
const tables = {
  "auth.user": ["id", "username", "role", "created_at"],
  "public.spectra_projects": ["id", "name", "created_at"],
  "public.spectra_project_memberships": ["project_id", "user_id", "created_at"],
  "public.spectra_builds": [
    "id",
    "project_id",
    "repository",
    "commit_sha",
    "branch",
    "base_branch",
    "default_branch",
    "pull_request",
    "status",
    "change_status",
    "created_at",
  ],
  "public.spectra_baselines": [
    "id",
    "project_id",
    "repository",
    "branch",
    "screenshot_key",
    "name",
    "is_deleted",
  ],
  "public.spectra_screenshots": [
    "id",
    "build_id",
    "screenshot_key",
    "name",
    "status",
    "review_status",
    "diff_pixels",
    "diff_percentage",
    "width",
    "height",
    "reference_baseline_id",
    "target_baseline_id",
  ],
  "public.spectra_github_checks": [
    "build_id",
    "app_id",
    "installation_id",
    "check_run_id",
  ],
  "public.spectra_github_repository_bindings": ["project_id", "repository"],
  "public.spectra_github_check_queue": [
    "build_id",
    "revision",
    "attempts",
    "next_attempt_at",
  ],
} as const;

const querySchema = z
  .object({
    table: z
      .enum(
        Object.keys(tables) as [
          keyof typeof tables,
          ...(keyof typeof tables)[],
        ],
      )
      .optional(),
    limit: z
      .string()
      .regex(/^[1-9]\d?$/)
      .transform(Number)
      .pipe(z.number().max(50))
      .default(25),
    offset: z
      .string()
      .regex(/^(0|[1-9]\d{0,4})$/)
      .transform(Number)
      .pipe(z.number().max(10000))
      .default(0),
  })
  .strict();

const requests = new Map<string, { started: number; count: number }>();
function checkRate(userId: string) {
  const now = Date.now();
  for (const [id, entry] of requests) {
    if (now - entry.started >= 60_000) requests.delete(id);
  }
  const entry = requests.get(userId);
  if (entry && entry.count >= 120)
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  if (entry) entry.count++;
  else {
    if (requests.size >= 5000)
      throw createError({
        statusCode: 429,
        statusMessage: "Too many requests",
      });
    requests.set(userId, { started: now, count: 1 });
  }
}

export default defineEventHandler(async (event) => {
  setHeader(event, "Cache-Control", "no-store");
  if (getMethod(event) !== "GET")
    throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
  if (!isDatabaseViewerEnabled())
    throw createError({ statusCode: 404, statusMessage: "Not found" });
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
  checkRate(user.id);
  const { table, limit, offset } = await getValidatedQuery(
    event,
    (value: unknown) => {
      const parsed = querySchema.safeParse(value);
      return parsed.success ? parsed.data : false;
    },
  ).catch(() => {
    throw createError({ statusCode: 400, statusMessage: "Invalid query" });
  });
  const names = Object.keys(tables);
  if (!table) return { tables: names };
  const columns = tables[table];
  const [schema, name] = table.split(".") as [string, string];
  const selection = columns.map(
    (column) =>
      sql`left(${sql.identifier(column)}::text, 256) AS ${sql.identifier(column)}`,
  );
  const result = await withSessionIdentity(database, user.id, (tx) =>
    tx.execute(sql`SELECT ${sql.join(selection, sql`, `)}
      FROM ${sql.identifier(schema)}.${sql.identifier(name)}
      ORDER BY ${sql.join(
        columns
          .slice(0, table === "public.spectra_project_memberships" ? 2 : 1)
          .map((column) => sql.identifier(column)),
        sql`, `,
      )}
      LIMIT ${limit + 1} OFFSET ${offset}`),
  );
  return {
    tables: names,
    table,
    columns,
    rows: result.rows.slice(0, limit),
    hasMore: result.rows.length > limit && offset + limit <= 10000,
  };
});
