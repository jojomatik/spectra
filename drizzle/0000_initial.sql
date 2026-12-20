CREATE SCHEMA IF NOT EXISTS "auth";--> statement-breakpoint
CREATE TYPE "auth"."role" AS ENUM('admin', 'user');--> statement-breakpoint
CREATE TABLE "auth"."session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "auth"."session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "auth"."user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "auth"."role" DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_username_unique" UNIQUE("username")
);
--> statement-breakpoint
ALTER TABLE "auth"."user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_baselines" (
	"id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"repository" text NOT NULL,
	"branch" text NOT NULL,
	"screenshot_key" text NOT NULL,
	"name" text NOT NULL,
	"image" "bytea",
	"is_deleted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "spectra_baselines_pkey" PRIMARY KEY("project_id","repository","branch","screenshot_key"),
	CONSTRAINT "spectra_baselines_id_unique" UNIQUE("id"),
	CONSTRAINT "spectra_baselines_deleted_image_check" CHECK ("spectra_baselines"."is_deleted" = ("spectra_baselines"."image" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "spectra_baselines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_builds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"repository" text NOT NULL,
	"commit_sha" text NOT NULL,
	"branch" text NOT NULL,
	"base_branch" text NOT NULL,
	"default_branch" text NOT NULL,
	"pull_request" text,
	"status" text NOT NULL,
	"change_status" text DEFAULT 'unchanged' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "spectra_builds_status_check" CHECK ("spectra_builds"."status" IN ('changed', 'unchanged', 'approved', 'rejected')),
	CONSTRAINT "spectra_builds_change_status_check" CHECK ("spectra_builds"."change_status" IN ('changed', 'unchanged'))
);
--> statement-breakpoint
ALTER TABLE "spectra_builds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_github_check_queue" (
	"build_id" uuid PRIMARY KEY NOT NULL,
	"revision" bigint DEFAULT 1 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "spectra_github_check_queue" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_github_checks" (
	"build_id" uuid PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"installation_id" text NOT NULL,
	"check_run_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "spectra_github_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_github_repository_bindings" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"singleton" boolean DEFAULT true NOT NULL,
	"repository" text NOT NULL,
	CONSTRAINT "spectra_github_repository_bindings_singleton_check" CHECK ("spectra_github_repository_bindings"."singleton")
);
--> statement-breakpoint
ALTER TABLE "spectra_github_repository_bindings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_github_settings" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"app_id" text NOT NULL,
	"installation_id" text NOT NULL,
	"private_key_encrypted" text NOT NULL,
	CONSTRAINT "spectra_github_settings_singleton_check" CHECK ("spectra_github_settings"."singleton")
);
--> statement-breakpoint
ALTER TABLE "spectra_github_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_login_attempts" (
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "spectra_login_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_project_memberships" (
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "spectra_project_memberships_pkey" PRIMARY KEY("project_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "spectra_project_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_projects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "spectra_projects_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "spectra_projects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "spectra_screenshots" (
	"id" uuid PRIMARY KEY NOT NULL,
	"build_id" uuid NOT NULL,
	"screenshot_key" text NOT NULL,
	"name" text NOT NULL,
	"status" text NOT NULL,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"diff_pixels" integer NOT NULL,
	"diff_percentage" double precision NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"image" "bytea",
	"baseline_image" "bytea",
	"diff_image" "bytea",
	"reference_baseline_id" uuid,
	"target_baseline_id" uuid,
	CONSTRAINT "spectra_screenshots_build_key_unique" UNIQUE("build_id","screenshot_key"),
	CONSTRAINT "spectra_screenshots_status_check" CHECK ("spectra_screenshots"."status" IN ('added', 'changed', 'unchanged', 'removed')),
	CONSTRAINT "spectra_screenshots_review_status_check" CHECK ("spectra_screenshots"."review_status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "spectra_screenshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_baselines" ADD CONSTRAINT "spectra_baselines_project_id_spectra_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."spectra_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_builds" ADD CONSTRAINT "spectra_builds_project_id_spectra_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."spectra_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_github_check_queue" ADD CONSTRAINT "spectra_github_check_queue_build_id_spectra_builds_id_fk" FOREIGN KEY ("build_id") REFERENCES "public"."spectra_builds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_github_checks" ADD CONSTRAINT "spectra_github_checks_build_id_spectra_builds_id_fk" FOREIGN KEY ("build_id") REFERENCES "public"."spectra_builds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_github_repository_bindings" ADD CONSTRAINT "spectra_github_repository_bindings_project_id_spectra_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."spectra_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_github_repository_bindings" ADD CONSTRAINT "spectra_github_repository_bindings_singleton_spectra_github_settings_singleton_fk" FOREIGN KEY ("singleton") REFERENCES "public"."spectra_github_settings"("singleton") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_project_memberships" ADD CONSTRAINT "spectra_project_memberships_project_id_spectra_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."spectra_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_project_memberships" ADD CONSTRAINT "spectra_project_memberships_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spectra_screenshots" ADD CONSTRAINT "spectra_screenshots_build_id_spectra_builds_id_fk" FOREIGN KEY ("build_id") REFERENCES "public"."spectra_builds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_session_user_id_idx" ON "auth"."session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "spectra_builds_created" ON "spectra_builds" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "spectra_login_attempts_time" ON "spectra_login_attempts" USING btree ("attempted_at");--> statement-breakpoint
CREATE INDEX "spectra_project_memberships_user_id_idx" ON "spectra_project_memberships" USING btree ("user_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$ SELECT coalesce((SELECT u.role::text FROM auth."user" u WHERE u.id = auth.uid()), 'user') $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth.is_admin() RETURNS boolean
LANGUAGE sql STABLE
AS $$ SELECT auth.role() = 'admin' $$;--> statement-breakpoint
CREATE ROLE spectra_app NOLOGIN;--> statement-breakpoint
GRANT USAGE ON SCHEMA public, auth TO spectra_app;--> statement-breakpoint
GRANT USAGE ON TYPE auth.role TO spectra_app;--> statement-breakpoint
GRANT SELECT (id, username, role, created_at), INSERT, UPDATE, DELETE ON auth."user" TO spectra_app;--> statement-breakpoint
GRANT SELECT (id, name, created_at), INSERT, UPDATE, DELETE ON spectra_projects TO spectra_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON spectra_project_memberships, spectra_builds, spectra_baselines, spectra_screenshots TO spectra_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON spectra_github_settings, spectra_github_repository_bindings, spectra_github_checks, spectra_github_check_queue TO spectra_app;--> statement-breakpoint
CREATE POLICY spectra_login_attempts_admin_only ON spectra_login_attempts
  FOR ALL USING (auth.role() = 'admin')
  WITH CHECK (auth.role() = 'admin');--> statement-breakpoint
CREATE POLICY spectra_projects_member_read ON spectra_projects
  FOR SELECT USING (
    auth.role() = 'admin' OR EXISTS (
      SELECT 1 FROM spectra_project_memberships m
      WHERE m.project_id = spectra_projects.id AND m.user_id = auth.uid()
    )
  );--> statement-breakpoint
CREATE POLICY spectra_projects_admin_write ON spectra_projects
  FOR ALL USING (auth.role() = 'admin')
  WITH CHECK (auth.role() = 'admin');--> statement-breakpoint
CREATE POLICY spectra_project_memberships_member_read ON spectra_project_memberships
  FOR SELECT USING (auth.role() = 'admin' OR user_id = auth.uid());--> statement-breakpoint
CREATE POLICY spectra_project_memberships_admin_write ON spectra_project_memberships
  FOR ALL USING (auth.role() = 'admin')
  WITH CHECK (auth.role() = 'admin');--> statement-breakpoint
CREATE POLICY spectra_user_self_read ON auth."user"
  FOR SELECT USING (auth.role() = 'admin' OR id = auth.uid());--> statement-breakpoint
CREATE POLICY spectra_user_admin_write ON auth."user"
  FOR ALL USING (auth.role() = 'admin')
  WITH CHECK (auth.role() = 'admin');--> statement-breakpoint
CREATE POLICY spectra_session_owner_access ON auth."session"
  FOR ALL USING (auth.role() = 'admin' OR user_id = auth.uid())
  WITH CHECK (auth.role() = 'admin' OR user_id = auth.uid());--> statement-breakpoint
CREATE POLICY spectra_baselines_member_access ON spectra_baselines
  FOR ALL USING (
    auth.role() = 'admin' OR EXISTS (
      SELECT 1 FROM spectra_project_memberships m
      WHERE m.project_id = spectra_baselines.project_id AND m.user_id = auth.uid()
    )
  ) WITH CHECK (
    auth.role() = 'admin' OR EXISTS (
      SELECT 1 FROM spectra_project_memberships m
      WHERE m.project_id = spectra_baselines.project_id AND m.user_id = auth.uid()
    )
  );--> statement-breakpoint
CREATE POLICY spectra_builds_member_access ON spectra_builds
  FOR ALL USING (
    auth.role() = 'admin' OR EXISTS (
      SELECT 1 FROM spectra_project_memberships m
      WHERE m.project_id = spectra_builds.project_id AND m.user_id = auth.uid()
    )
  ) WITH CHECK (
    auth.role() = 'admin' OR EXISTS (
      SELECT 1 FROM spectra_project_memberships m
      WHERE m.project_id = spectra_builds.project_id AND m.user_id = auth.uid()
    )
  );--> statement-breakpoint
CREATE POLICY spectra_screenshots_member_access ON spectra_screenshots
  FOR ALL USING (
    auth.role() = 'admin' OR EXISTS (
      SELECT 1 FROM spectra_builds b
      JOIN spectra_project_memberships m ON m.project_id = b.project_id
      WHERE b.id = spectra_screenshots.build_id AND m.user_id = auth.uid()
    )
  ) WITH CHECK (
    auth.role() = 'admin' OR EXISTS (
      SELECT 1 FROM spectra_builds b
      JOIN spectra_project_memberships m ON m.project_id = b.project_id
      WHERE b.id = spectra_screenshots.build_id AND m.user_id = auth.uid()
    )
  );--> statement-breakpoint
CREATE POLICY spectra_github_settings_admin_only ON spectra_github_settings
  FOR ALL USING (auth.role() = 'admin')
  WITH CHECK (auth.role() = 'admin');--> statement-breakpoint
CREATE POLICY spectra_github_binding_admin_only ON spectra_github_repository_bindings
  FOR ALL USING (auth.role() = 'admin')
  WITH CHECK (auth.role() = 'admin');--> statement-breakpoint
CREATE POLICY spectra_github_checks_admin_only ON spectra_github_checks
  FOR ALL USING (auth.role() = 'admin')
  WITH CHECK (auth.role() = 'admin');--> statement-breakpoint
CREATE POLICY spectra_github_check_queue_admin_only ON spectra_github_check_queue
  FOR ALL USING (auth.role() = 'admin')
  WITH CHECK (auth.role() = 'admin');