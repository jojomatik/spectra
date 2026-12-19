BEGIN;

CREATE TABLE IF NOT EXISTS spectra_admin (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  username text NOT NULL,
  password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS spectra_sessions (
  token_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS spectra_login_attempts (
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS spectra_login_attempts_time ON spectra_login_attempts (attempted_at);
CREATE TABLE IF NOT EXISTS spectra_projects (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS spectra_builds (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES spectra_projects(id) ON DELETE CASCADE,
  repository text NOT NULL,
  commit_sha text NOT NULL,
  branch text NOT NULL,
  base_branch text NOT NULL,
  default_branch text NOT NULL,
  pull_request text,
  status text NOT NULL CHECK (status IN ('changed', 'unchanged', 'approved', 'rejected')),
  change_status text NOT NULL DEFAULT 'unchanged' CHECK (change_status IN ('changed', 'unchanged')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS spectra_builds_created ON spectra_builds (created_at DESC);
CREATE TABLE IF NOT EXISTS spectra_baselines (
  id uuid NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES spectra_projects(id) ON DELETE CASCADE,
  repository text NOT NULL,
  branch text NOT NULL,
  screenshot_key text NOT NULL,
  name text NOT NULL,
  image bytea,
  is_deleted boolean NOT NULL DEFAULT false,
  CHECK (is_deleted = (image IS NULL)),
  PRIMARY KEY (project_id, repository, branch, screenshot_key)
);
CREATE TABLE IF NOT EXISTS spectra_screenshots (
  id uuid PRIMARY KEY,
  build_id uuid NOT NULL REFERENCES spectra_builds(id) ON DELETE CASCADE,
  screenshot_key text NOT NULL,
  name text NOT NULL,
  status text NOT NULL CHECK (status IN ('added', 'changed', 'unchanged', 'removed')),
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
  diff_pixels integer NOT NULL,
  diff_percentage double precision NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  image bytea,
  baseline_image bytea,
  diff_image bytea,
  reference_baseline_id uuid,
  target_baseline_id uuid,
  UNIQUE (build_id, screenshot_key)
);
COMMIT;
