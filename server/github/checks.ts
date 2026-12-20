import { and, asc, eq, lte, sql } from "drizzle-orm";
import {
  spectraBuilds,
  spectraGithubCheckQueue,
  spectraGithubChecks,
  spectraGithubRepositoryBindings,
  spectraGithubSettings,
} from "../database/schema";
import { initializeDatabase } from "../utils/database";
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
  const { database } = await initializeDatabase();
  await database
    .insert(spectraGithubCheckQueue)
    .values({ buildId })
    .onConflictDoUpdate({
      target: spectraGithubCheckQueue.buildId,
      set: {
        revision: sql`${spectraGithubCheckQueue.revision} + 1`,
        attempts: 0,
        nextAttemptAt: new Date(),
      },
    });
  await processBuildCheck(buildId);
}

const processing = new Set<string>();

async function processBuildCheck(buildId: string): Promise<void> {
  const { database } = await initializeDatabase();
  if (processing.has(buildId)) return;
  processing.add(buildId);
  let job: { revision: number; attempts: number } | undefined;
  try {
    [job] = await database
      .select({
        revision: spectraGithubCheckQueue.revision,
        attempts: spectraGithubCheckQueue.attempts,
      })
      .from(spectraGithubCheckQueue)
      .where(
        and(
          eq(spectraGithubCheckQueue.buildId, buildId),
          lte(spectraGithubCheckQueue.nextAttemptAt, new Date()),
        ),
      )
      .limit(1);
    if (!job) return;
    const [build] = await database
      .select({
        id: spectraBuilds.id,
        projectId: spectraBuilds.projectId,
        repository: spectraBuilds.repository,
        commit_sha: spectraBuilds.commitSha,
        status: spectraBuilds.status,
      })
      .from(spectraBuilds)
      .where(eq(spectraBuilds.id, buildId))
      .limit(1);
    if (build) {
      const [settings] = await database
        .select({
          app_id: spectraGithubSettings.appId,
          installation_id: spectraGithubSettings.installationId,
          private_key_encrypted: spectraGithubSettings.privateKeyEncrypted,
        })
        .from(spectraGithubSettings)
        .innerJoin(
          spectraGithubRepositoryBindings,
          eq(
            spectraGithubRepositoryBindings.singleton,
            spectraGithubSettings.singleton,
          ),
        )
        .where(
          and(
            eq(spectraGithubRepositoryBindings.projectId, build.projectId),
            sql`lower(${spectraGithubRepositoryBindings.repository}) = lower(${build.repository})`,
          ),
        )
        .limit(1);
      if (settings) {
        const [existing] = await database
          .select({
            app_id: spectraGithubChecks.appId,
            installation_id: spectraGithubChecks.installationId,
            check_run_id: spectraGithubChecks.checkRunId,
          })
          .from(spectraGithubChecks)
          .where(eq(spectraGithubChecks.buildId, buildId))
          .limit(1);
        const checkId = await publishGitHubCheck(settings, build, existing);
        const values = {
          buildId,
          appId: settings.app_id,
          installationId: settings.installation_id,
          checkRunId: checkId,
        };
        await database
          .insert(spectraGithubChecks)
          .values(values)
          .onConflictDoUpdate({
            target: spectraGithubChecks.buildId,
            set: values,
          });
      }
    }
    await database
      .delete(spectraGithubCheckQueue)
      .where(
        and(
          eq(spectraGithubCheckQueue.buildId, buildId),
          eq(spectraGithubCheckQueue.revision, job.revision),
        ),
      );
  } catch (error) {
    if (job) {
      await database
        .update(spectraGithubCheckQueue)
        .set({
          attempts: job.attempts + 1,
          nextAttemptAt: new Date(
            Date.now() +
              Math.min(3600, 30 * 2 ** Math.min(job.attempts, 7)) * 1000,
          ),
        })
        .where(
          and(
            eq(spectraGithubCheckQueue.buildId, buildId),
            eq(spectraGithubCheckQueue.revision, job.revision),
          ),
        );
    }
    throw error;
  } finally {
    processing.delete(buildId);
  }
}

export async function retryPendingChecks(): Promise<void> {
  const { database } = await initializeDatabase();
  const jobs = await database
    .select({ buildId: spectraGithubCheckQueue.buildId })
    .from(spectraGithubCheckQueue)
    .where(lte(spectraGithubCheckQueue.nextAttemptAt, new Date()))
    .orderBy(asc(spectraGithubCheckQueue.nextAttemptAt))
    .limit(25);
  for (const job of jobs) {
    try {
      await processBuildCheck(job.buildId);
    } catch {
      console.error("Could not publish GitHub check");
    }
  }
}
