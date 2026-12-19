BEGIN;
CREATE TABLE IF NOT EXISTS spectra_github_check_queue (
  build_id uuid PRIMARY KEY REFERENCES spectra_builds(id) ON DELETE CASCADE,
  revision bigint NOT NULL DEFAULT 1,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
