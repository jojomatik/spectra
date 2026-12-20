import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { afterAll, test } from "vitest";
import {
  appJwt,
  decryptPrivateKey,
  encryptPrivateKey,
  validatePrivateKey,
} from "./crypto";
import { publishGitHubCheck } from "./checks";

const originalKey = process.env.SPECTRA_GITHUB_ENCRYPTION_KEY;
const originalOrigin = process.env.SPECTRA_PUBLIC_ORIGIN;
const originalFetch = globalThis.fetch;
process.env.SPECTRA_GITHUB_ENCRYPTION_KEY = randomBytes(32).toString("base64");
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();

afterAll(() => {
  if (originalKey === undefined)
    delete process.env.SPECTRA_GITHUB_ENCRYPTION_KEY;
  else process.env.SPECTRA_GITHUB_ENCRYPTION_KEY = originalKey;
  if (originalOrigin === undefined) delete process.env.SPECTRA_PUBLIC_ORIGIN;
  else process.env.SPECTRA_PUBLIC_ORIGIN = originalOrigin;
  globalThis.fetch = originalFetch;
});

test("private keys are encrypted with authenticated randomized encryption", () => {
  validatePrivateKey(pem);
  assert.throws(() => validatePrivateKey("not a key"));
  const first = encryptPrivateKey(pem);
  assert.notEqual(first, encryptPrivateKey(pem));
  assert.ok(!first.includes(pem));
  assert.equal(decryptPrivateKey(first), pem);
  const parts = first.split(":");
  const tag = Buffer.from(parts[2]!, "base64");
  tag[0] = tag[0]! ^ 1;
  parts[2] = tag.toString("base64");
  assert.throws(() => decryptPrivateKey(parts.join(":")));
  process.env.SPECTRA_GITHUB_ENCRYPTION_KEY = "invalid";
  assert.throws(() => encryptPrivateKey(pem));
  process.env.SPECTRA_GITHUB_ENCRYPTION_KEY =
    randomBytes(32).toString("base64");
});

test("app JWT is signed and has bounded lifetime", () => {
  const [header, payload, signature] = appJwt("123", pem, 1000).split(".");
  assert.deepEqual(JSON.parse(Buffer.from(payload!, "base64url").toString()), {
    iss: "123",
    iat: 940,
    exp: 1540,
  });
  assert.ok(
    verify(
      "RSA-SHA256",
      Buffer.from(`${header}.${payload}`),
      publicKey,
      Buffer.from(signature!, "base64url"),
    ),
  );
});

test("creates and updates checks without exposing credentials in request body", async () => {
  const calls: {
    url: string;
    method: string;
    body: Record<string, unknown>;
  }[] = [];
  globalThis.fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init!.method!,
      body: init!.body ? JSON.parse(String(init!.body)) : {},
    });
    if (String(input).includes("/access_tokens"))
      return Response.json({ token: "installation-token" });
    if (init!.method === "GET") return Response.json({ check_runs: [] });
    return Response.json({ id: 456 });
  };
  process.env.SPECTRA_PUBLIC_ORIGIN = "https://spectra.example";
  const settings = {
    app_id: "123",
    installation_id: "789",
    private_key_encrypted: encryptPrivateKey(pem),
  };
  const build = {
    id: "build-id",
    repository: "owner/repo",
    commit_sha: "a".repeat(40),
    status: "changed",
  };
  assert.equal(await publishGitHubCheck(settings, build), "456");
  assert.equal(
    calls[0]!.url,
    "https://api.github.com/app/installations/789/access_tokens",
  );
  assert.equal(calls[2]!.method, "POST");
  assert.equal(calls[2]!.body.conclusion, "action_required");
  assert.equal(
    calls[2]!.body.details_url,
    "https://spectra.example/builds/build-id",
  );
  assert.ok(!JSON.stringify(calls).includes(pem));
  assert.equal(
    await publishGitHubCheck(
      settings,
      { ...build, status: "approved" },
      { app_id: "123", installation_id: "789", check_run_id: "456" },
    ),
    "456",
  );
  assert.equal(calls[4]!.method, "PATCH");
  assert.equal(
    calls[4]!.url,
    "https://api.github.com/repos/owner/repo/check-runs/456",
  );
  assert.equal(calls[4]!.body.conclusion, "success");
  assert.ok(!("head_sha" in calls[4]!.body));
  await assert.rejects(() =>
    publishGitHubCheck(settings, { ...build, repository: "../evil" }),
  );
  await publishGitHubCheck(settings, { ...build, status: "rejected" });
  assert.equal(calls[7]!.body.conclusion, "failure");
  globalThis.fetch = async () =>
    new Response("sensitive error", { status: 403 });
  await assert.rejects(
    () => publishGitHubCheck(settings, build),
    (error: Error) => error.message === "GitHub API request failed (403)",
  );
  const methods: string[] = [];
  globalThis.fetch = async (input, init) => {
    methods.push(init!.method!);
    if (String(input).includes("/access_tokens"))
      return Response.json({ token: "installation-token" });
    if (init!.method === "GET")
      return Response.json({
        check_runs: [{ id: 456, external_id: build.id, app: { id: 123 } }],
      });
    return Response.json({ id: 456 });
  };
  await publishGitHubCheck(settings, build);
  assert.deepEqual(methods, ["POST", "GET", "PATCH"]);
});
