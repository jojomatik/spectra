import { readFile } from "node:fs/promises";

export type BuildMetadata = {
  repository: string;
  commit: string;
  branch: string;
  baseBranch: string | null;
  defaultBranch: string;
  pullRequest: number | null;
};

type GitHubEvent = {
  pull_request?: {
    number?: number;
    head?: { sha?: string };
    base?: { ref?: string };
  };
  number?: number;
  repository?: { default_branch?: string };
};

export async function githubMetadata(
  env: NodeJS.ProcessEnv,
): Promise<BuildMetadata> {
  let event: GitHubEvent = {};
  if (env.GITHUB_EVENT_PATH) {
    event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, "utf8"));
  }
  const repository = env.GITHUB_REPOSITORY;
  const commit = event.pull_request?.head?.sha || env.GITHUB_SHA;
  const branch =
    env.GITHUB_HEAD_REF ||
    env.GITHUB_REF_NAME ||
    env.GITHUB_REF?.replace(/^refs\/heads\//, "");
  const defaultBranch =
    env.GITHUB_DEFAULT_BRANCH || event.repository?.default_branch;
  const pullRequest =
    event.pull_request?.number ??
    (env.GITHUB_EVENT_NAME?.startsWith("pull_request") ? event.number : null) ??
    null;
  if (!repository || !commit || !branch || !defaultBranch) {
    throw new Error(
      "GITHUB_REPOSITORY, GITHUB_SHA, branch and default branch metadata are required",
    );
  }
  if (
    pullRequest !== null &&
    (!Number.isInteger(pullRequest) || pullRequest < 1)
  ) {
    throw new Error("Invalid pull request number in GitHub event");
  }
  return {
    repository,
    commit,
    branch,
    baseBranch: env.GITHUB_BASE_REF || event.pull_request?.base?.ref || null,
    defaultBranch,
    pullRequest,
  };
}
