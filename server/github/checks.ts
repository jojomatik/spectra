import { db } from "../utils/spectra";
import { appJwt, decryptPrivateKey } from "./crypto";
import { githubRepository } from "./repository";

type Settings = {
  app_id: string;
  installation_id: string;
  private_key_encrypted: string;
};
type Build = {
  id: string;
  repository: string;
  commit_sha: string;
  status: string;
};
type ExistingCheck = {
  app_id: string;
  installation_id: string;
  check_run_id: string;
};

async function githubRequest(
  path: string,
  method: string,
  token: string,
  body?: object,
): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: ["Bearer", token].join(" "),
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Spectra",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok)
    throw new Error(`GitHub API request failed (${response.status})`);
  const value: unknown = await response.json();
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid GitHub API response");
  return value as Record<string, unknown>;
}

export async function publishGitHubCheck(
  settings: Settings,
  build: Build,
  existing?: ExistingCheck,
): Promise<string> {
  const repository = githubRepository(build.repository);
  if (!repository || !/^[a-f0-9]{40}$/i.test(build.commit_sha)) {
    throw new Error("Invalid GitHub repository or commit");
  }
  if (
    !/^[1-9]\d{0,19}$/.test(settings.app_id) ||
    !/^[1-9]\d{0,19}$/.test(settings.installation_id)
  )
    throw new Error("Invalid GitHub App settings");
  const jwt = appJwt(
    settings.app_id,
    decryptPrivateKey(settings.private_key_encrypted),
  );
  const installation = await githubRequest(
    `/app/installations/${settings.installation_id}/access_tokens`,
    "POST",
    jwt,
    {},
  );
  if (typeof installation.token !== "string" || !installation.token)
    throw new Error("Invalid GitHub installation response");
  let checkId =
    existing &&
    existing.app_id === settings.app_id &&
    existing.installation_id === settings.installation_id &&
    /^[1-9]\d*$/.test(existing.check_run_id)
      ? existing.check_run_id
      : undefined;
  const base = `/repos/${encodeURIComponent(repository[1]!)}/${encodeURIComponent(repository[2]!)}/check-runs`;
  if (!checkId) {
    for (let page = 1; page <= 10; page++) {
      const list = await githubRequest(
        `/repos/${encodeURIComponent(repository[1]!)}/${encodeURIComponent(repository[2]!)}/commits/${build.commit_sha}/check-runs?check_name=Spectra%20visual%20review&per_page=100&page=${page}`,
        "GET",
        installation.token,
      );
      if (!Array.isArray(list.check_runs))
        throw new Error("Invalid GitHub check list");
      const match = (
        list.check_runs as Array<{
          external_id?: unknown;
          app?: { id?: unknown };
          id?: unknown;
        }>
      ).find(
        (run) =>
          run?.external_id === build.id &&
          String(run?.app?.id) === settings.app_id &&
          /^[1-9]\d*$/.test(String(run?.id)),
      );
      if (match) {
        checkId = String(match.id);
        break;
      }
      if (list.check_runs.length < 100) break;
      if (page === 10)
        throw new Error("GitHub check list exceeds reconciliation limit");
    }
  }
  const status = build.status;
  const conclusion =
    status === "unchanged" || status === "approved"
      ? "success"
      : status === "rejected"
        ? "failure"
        : "action_required";
  const summary =
    conclusion === "success"
      ? "Visual changes have been reviewed or no changes were detected."
      : conclusion === "failure"
        ? "Visual changes were rejected."
        : "Visual changes require review in Spectra.";
  const body: Record<string, unknown> = {
    name: "Spectra visual review",
    external_id: build.id,
    status: "completed",
    conclusion,
    output: { title: "Spectra visual review", summary },
  };
  if (!checkId) body.head_sha = build.commit_sha;
  const origin = process.env.SPECTRA_PUBLIC_ORIGIN;
  if (origin) {
    try {
      const url = new URL(origin);
      if (
        (url.protocol === "https:" || url.protocol === "http:") &&
        !url.username &&
        !url.password
      ) {
        body.details_url = new URL(
          `/builds/${encodeURIComponent(build.id)}`,
          url.origin,
        ).href;
      }
    } catch {
      /* An invalid public origin is not sent to GitHub. */
    }
  }
  const result = await githubRequest(
    checkId ? `${base}/${checkId}` : base,
    checkId ? "PATCH" : "POST",
    installation.token,
    body,
  );
  if (
    (typeof result.id !== "number" ||
      !Number.isSafeInteger(result.id) ||
      result.id <= 0) &&
    (typeof result.id !== "string" || !/^[1-9]\d*$/.test(result.id))
  ) {
    throw new Error("Invalid GitHub check response");
  }
  return String(result.id);
}

export async function publishBuildCheck(buildId: string): Promise<void> {
  await db().query(
    "INSERT INTO spectra_github_check_queue (build_id) VALUES ($1) ON CONFLICT (build_id) DO UPDATE SET revision=spectra_github_check_queue.revision+1, attempts=0, next_attempt_at=now()",
    [buildId],
  );
  await processBuildCheck(buildId);
}

async function processBuildCheck(buildId: string): Promise<void> {
  const client = await db().connect();
  let locked = false;
  let revision: string | undefined;
  try {
    locked = (
      await client.query(
        "SELECT pg_try_advisory_lock(hashtextextended('spectra-github:' || $1, 0)) AS locked",
        [buildId],
      )
    ).rows[0].locked;
    if (!locked) return;
    const job = (
      await client.query(
        "SELECT revision FROM spectra_github_check_queue WHERE build_id=$1 AND next_attempt_at <= now()",
        [buildId],
      )
    ).rows[0];
    if (!job) return;
    revision = job.revision;
    const build = (
      await client.query(
        "SELECT id,project_id,repository,commit_sha,status FROM spectra_builds WHERE id=$1",
        [buildId],
      )
    ).rows[0] as Build | undefined;
    if (build) {
      const settings = (
        await client.query(
          "SELECT s.app_id,s.installation_id,s.private_key_encrypted FROM spectra_github_settings s JOIN spectra_github_repository_bindings b ON b.singleton=s.singleton JOIN spectra_builds build ON build.project_id=b.project_id WHERE s.singleton=true AND build.id=$1 AND lower(build.repository)=lower(b.repository)",
          [buildId],
        )
      ).rows[0] as Settings | undefined;
      if (settings) {
        const existing = (
          await client.query(
            "SELECT app_id,installation_id,check_run_id FROM spectra_github_checks WHERE build_id=$1",
            [buildId],
          )
        ).rows[0] as ExistingCheck | undefined;
        const checkId = await publishGitHubCheck(settings, build, existing);
        await client.query(
          "INSERT INTO spectra_github_checks (build_id,app_id,installation_id,check_run_id) VALUES ($1,$2,$3,$4) ON CONFLICT (build_id) DO UPDATE SET app_id=EXCLUDED.app_id,installation_id=EXCLUDED.installation_id,check_run_id=EXCLUDED.check_run_id",
          [buildId, settings.app_id, settings.installation_id, checkId],
        );
      }
    }
    await client.query(
      "DELETE FROM spectra_github_check_queue WHERE build_id=$1 AND revision=$2",
      [buildId, revision],
    );
  } catch (error) {
    if (revision !== undefined) {
      await client.query(
        "UPDATE spectra_github_check_queue SET attempts=attempts+1, next_attempt_at=now() + make_interval(secs => LEAST(3600, 30 * power(2, LEAST(attempts, 7)))::int) WHERE build_id=$1 AND revision=$2",
        [buildId, revision],
      );
    }
    throw error;
  } finally {
    if (locked) {
      try {
        await client.query(
          "SELECT pg_advisory_unlock(hashtextextended('spectra-github:' || $1, 0))",
          [buildId],
        );
      } catch {
        client.release(true);
        locked = false;
      }
      if (locked) client.release();
    } else {
      client.release();
    }
  }
}

export async function retryPendingChecks(): Promise<void> {
  const jobs = await db().query(
    "SELECT build_id FROM spectra_github_check_queue WHERE next_attempt_at <= now() ORDER BY next_attempt_at LIMIT 25",
  );
  for (const job of jobs.rows) {
    try {
      await processBuildCheck(job.build_id);
    } catch {
      console.error("Could not publish GitHub check");
    }
  }
}
