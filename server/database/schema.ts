import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  bigint,
} from "drizzle-orm/pg-core";

const auth = pgSchema("auth");
export const authRole = auth.enum("role", ["admin", "user"]);
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
});

export const spectraLoginAttempts = pgTable(
  "spectra_login_attempts",
  {
    attemptedAt: timestamp("attempted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("spectra_login_attempts_time").on(table.attemptedAt)],
).enableRLS();

export const spectraProjects = pgTable("spectra_projects", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}).enableRLS();

export const spectraBuilds = pgTable(
  "spectra_builds",
  {
    id: uuid("id").primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => spectraProjects.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    commitSha: text("commit_sha").notNull(),
    branch: text("branch").notNull(),
    baseBranch: text("base_branch").notNull(),
    defaultBranch: text("default_branch").notNull(),
    pullRequest: text("pull_request"),
    status: text("status").notNull(),
    changeStatus: text("change_status").default("unchanged").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("spectra_builds_created").on(table.createdAt.desc()),
    check(
      "spectra_builds_status_check",
      sql`${table.status} IN ('changed', 'unchanged', 'approved', 'rejected')`,
    ),
    check(
      "spectra_builds_change_status_check",
      sql`${table.changeStatus} IN ('changed', 'unchanged')`,
    ),
  ],
).enableRLS();

export const spectraBaselines = pgTable(
  "spectra_baselines",
  {
    id: uuid("id").notNull().unique(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => spectraProjects.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    branch: text("branch").notNull(),
    screenshotKey: text("screenshot_key").notNull(),
    name: text("name").notNull(),
    image: bytea("image"),
    isDeleted: boolean("is_deleted").default(false).notNull(),
  },
  (table) => [
    primaryKey({
      name: "spectra_baselines_pkey",
      columns: [
        table.projectId,
        table.repository,
        table.branch,
        table.screenshotKey,
      ],
    }),
    check(
      "spectra_baselines_deleted_image_check",
      sql`${table.isDeleted} = (${table.image} IS NULL)`,
    ),
  ],
).enableRLS();

export const spectraScreenshots = pgTable(
  "spectra_screenshots",
  {
    id: uuid("id").primaryKey(),
    buildId: uuid("build_id")
      .notNull()
      .references(() => spectraBuilds.id, { onDelete: "cascade" }),
    screenshotKey: text("screenshot_key").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull(),
    reviewStatus: text("review_status").default("pending").notNull(),
    diffPixels: integer("diff_pixels").notNull(),
    diffPercentage: doublePrecision("diff_percentage").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    image: bytea("image"),
    baselineImage: bytea("baseline_image"),
    diffImage: bytea("diff_image"),
    referenceBaselineId: uuid("reference_baseline_id"),
    targetBaselineId: uuid("target_baseline_id"),
  },
  (table) => [
    unique("spectra_screenshots_build_key_unique").on(
      table.buildId,
      table.screenshotKey,
    ),
    check(
      "spectra_screenshots_status_check",
      sql`${table.status} IN ('added', 'changed', 'unchanged', 'removed')`,
    ),
    check(
      "spectra_screenshots_review_status_check",
      sql`${table.reviewStatus} IN ('pending', 'approved', 'rejected')`,
    ),
  ],
).enableRLS();

export const spectraGithubSettings = pgTable(
  "spectra_github_settings",
  {
    singleton: boolean("singleton").default(true).primaryKey(),
    appId: text("app_id").notNull(),
    installationId: text("installation_id").notNull(),
    privateKeyEncrypted: text("private_key_encrypted").notNull(),
  },
  (table) => [
    check("spectra_github_settings_singleton_check", sql`${table.singleton}`),
  ],
).enableRLS();

export const spectraGithubChecks = pgTable("spectra_github_checks", {
  buildId: uuid("build_id")
    .primaryKey()
    .references(() => spectraBuilds.id, { onDelete: "cascade" }),
  appId: text("app_id").notNull(),
  installationId: text("installation_id").notNull(),
  checkRunId: text("check_run_id").notNull(),
}).enableRLS();

export const spectraGithubRepositoryBindings = pgTable(
  "spectra_github_repository_bindings",
  {
    projectId: uuid("project_id")
      .primaryKey()
      .references(() => spectraProjects.id, { onDelete: "cascade" }),
    singleton: boolean("singleton")
      .default(true)
      .notNull()
      .references(() => spectraGithubSettings.singleton, {
        onDelete: "cascade",
      }),
    repository: text("repository").notNull(),
  },
  (table) => [
    check(
      "spectra_github_repository_bindings_singleton_check",
      sql`${table.singleton}`,
    ),
  ],
).enableRLS();

export const spectraGithubCheckQueue = pgTable("spectra_github_check_queue", {
  buildId: uuid("build_id")
    .primaryKey()
    .references(() => spectraBuilds.id, { onDelete: "cascade" }),
  revision: bigint("revision", { mode: "number" }).default(1).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}).enableRLS();

export const authUser = auth
  .table("user", {
    id: uuid("id").defaultRandom().primaryKey(),
    username: text("username").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    role: authRole("role").default("user").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  })
  .enableRLS();

export const authSession = auth
  .table(
    "session",
    {
      id: uuid("id").defaultRandom().primaryKey(),
      userId: uuid("user_id")
        .notNull()
        .references(() => authUser.id, { onDelete: "cascade" }),
      tokenHash: text("token_hash").notNull().unique(),
      expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
      createdAt: timestamp("created_at", { withTimezone: true })
        .defaultNow()
        .notNull(),
    },
    (table) => [index("auth_session_user_id_idx").on(table.userId)],
  )
  .enableRLS();

export const spectraProjectMemberships = pgTable(
  "spectra_project_memberships",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => spectraProjects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: "spectra_project_memberships_pkey",
      columns: [table.projectId, table.userId],
    }),
    index("spectra_project_memberships_user_id_idx").on(table.userId),
  ],
).enableRLS();

export const schema = {
  authUser,
  authSession,
  spectraLoginAttempts,
  spectraProjects,
  spectraBuilds,
  spectraBaselines,
  spectraScreenshots,
  spectraGithubSettings,
  spectraGithubChecks,
  spectraGithubRepositoryBindings,
  spectraGithubCheckQueue,
  spectraProjectMemberships,
};
