import assert from "node:assert/strict";
import { analyzeCommits } from "@semantic-release/commit-analyzer";
import { generateNotes } from "@semantic-release/release-notes-generator";
import config from "../release.config.ts";

const pluginOptions = (name: string) => {
  const plugin = config.plugins.find(
    (item) => Array.isArray(item) && item[0] === name,
  );
  assert.ok(plugin, `Missing configured plugin: ${name}`);
  return plugin[1];
};
const fixtures = [
  "feat: add a feature fixture",
  "fix: correct a bug fixture",
  "lang: update translation fixture",
  "build(deps): update dependency fixture",
  "feat!: remove legacy fixture\n\nBREAKING CHANGE: clients must migrate",
];
const commits = fixtures.map((message, index) => ({
  message,
  hash: String(index + 1).repeat(40),
  committerDate: "2026-01-01T00:00:00Z",
}));
const context = {
  cwd: process.cwd(),
  env: process.env,
  logger: { log: () => {}, error: console.error },
  options: { repositoryUrl: "https://github.com/jojomatik/spectra.git" },
  commits,
  lastRelease: { version: "1.0.0", gitTag: "v1.0.0" },
  nextRelease: { version: "2.0.0", gitTag: "v2.0.0", type: "major" },
};
const analyzer = pluginOptions("@semantic-release/commit-analyzer");
const writer = pluginOptions("@semantic-release/release-notes-generator");
assert.equal(await analyzeCommits(analyzer, context), "major");
for (const [message, expected] of [
  [fixtures[2], "minor"],
  [fixtures[3], "patch"],
])
  assert.equal(
    await analyzeCommits(analyzer, { ...context, commits: [{ message }] }),
    expected,
  );
const notes = await generateNotes(writer, context);
for (const expected of [
  "Features",
  "add a feature fixture",
  "Bug Fixes",
  "correct a bug fixture",
  "Translation Updates",
  "update translation fixture",
  "Dependency updates",
  "update dependency fixture",
  "BREAKING CHANGES",
  "clients must migrate",
])
  assert.ok(notes.includes(expected), `Release notes missing: ${expected}`);
console.log(
  "Release analyzer and notes generator passed representative commit fixtures.",
);
