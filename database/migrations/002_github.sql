BEGIN;
CREATE TABLE IF NOT EXISTS spectra_github_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  app_id text NOT NULL,
  installation_id text NOT NULL,
  private_key_encrypted text NOT NULL
);
CREATE TABLE IF NOT EXISTS spectra_github_checks (
  build_id uuid PRIMARY KEY REFERENCES spectra_builds(id) ON DELETE CASCADE,
  app_id text NOT NULL,
  installation_id text NOT NULL,
  check_run_id text NOT NULL
);
CREATE TABLE IF NOT EXISTS spectra_github_repository_bindings (
  project_id uuid PRIMARY KEY REFERENCES spectra_projects(id) ON DELETE CASCADE,
  singleton boolean NOT NULL DEFAULT true REFERENCES spectra_github_settings(singleton) ON DELETE CASCADE CHECK (singleton),
  repository text NOT NULL
);
COMMIT;
