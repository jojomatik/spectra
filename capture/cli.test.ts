import assert from "node:assert/strict";
import { createServer } from "node:http";
import { writeFile, unlink } from "node:fs/promises";
import { test } from "node:test";
import { run } from "./cli";
import { loadConfig } from "./config";
import { discoverTargets } from "./capture";
import type { BuildMetadata } from "./metadata";
import type { Screenshot } from "./capture";

test("builds, captures, authenticates only to its host, and reports visual changes", async () => {
  const configPath = `capture/.test-config-${process.pid}.yml`;
  const eventPath = `capture/.test-event-${process.pid}.json`;
  const received: (BuildMetadata & { screenshots: Screenshot[] })[] = [];
  let loginCount = 0;
  let foreignCookie = "";
  let protectedCookie = "";
  let otherPortCookie = "";
  let crossPortImageRequests = 0;
  let status = "changed";
  let reviewStatus = "changed";
  const otherServer = createServer((request, response) => {
    otherPortCookie = request.headers.cookie || "";
    if (request.url === "/image") crossPortImageRequests++;
    response.end("Other port");
  });
  await new Promise<void>((resolve) => otherServer.listen(0, "::", resolve));
  const otherAddress = otherServer.address();
  assert(otherAddress && typeof otherAddress !== "string");
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    if (request.url === "/api/auth/login") {
      loginCount++;
      assert.deepEqual(JSON.parse(body), {
        username: "tester",
        password: "password",
      });
      response.setHeader(
        "Set-Cookie",
        "spectra_session=example; HttpOnly; Domain=localhost; Path=/",
      );
      response.end("{}");
    } else if (request.url === "/protected") {
      protectedCookie = request.headers.cookie || "";
      response.setHeader("Content-Type", "text/html");
      response.end(
        `<div style='height:1400px'>Protected<img src="http://localhost:${otherAddress.port}/image"></div>`,
      );
    } else if (request.url === "/foreign") {
      foreignCookie = request.headers.cookie || "";
      response.end("Foreign");
    } else if (request.url === "/api/builds") {
      assert.equal(
        request.headers.authorization,
        ["Bearer", "test-token"].join(" "),
      );
      received.push(JSON.parse(body));
      response.setHeader("Content-Type", "application/json");
      response.writeHead(201).end(
        JSON.stringify({
          build: { id: 1, status: reviewStatus, changeStatus: status },
        }),
      );
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "::", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  const url = `http://localhost:${address.port}`;
  const env = {
    ...process.env,
    SPECTRA_URL: url,
    SPECTRA_TOKEN: "test-token",
    SPECTRA_CAPTURE_USERNAME: "tester",
    SPECTRA_CAPTURE_PASSWORD: "password",
    GITHUB_REPOSITORY: "owner/repo",
    GITHUB_SHA: "merge-sha",
    GITHUB_HEAD_REF: "feature",
    GITHUB_BASE_REF: "main",
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_EVENT_NAME: "pull_request",
  };
  try {
    await writeFile(
      eventPath,
      JSON.stringify({
        pull_request: { number: 7, head: { sha: "head-sha" } },
        repository: { default_branch: "main" },
      }),
    );
    await writeFile(
      configPath,
      `
project:
  name: example
storybook:
  enabled: true
  buildCommand: node --version
  outputDirectory: capture/fixtures
baseUrl: ${url}
screenshots:
  - name: Protected
    url: /protected
    fullPage: true
  - name: Foreign
    url: http://127.0.0.1:${address.port}/foreign
    fullPage: false
  - name: Other port
    url: http://localhost:${otherAddress.port}/
    fullPage: false
viewport:
  width: 800
  height: 600
`,
    );
    assert.equal(await run(["--config", configPath], env), 1);
    status = "unchanged";
    reviewStatus = "unchanged";
    assert.equal(await run(["--config", configPath], env), 0);
    status = "changed";
    reviewStatus = "approved";
    await writeFile(
      eventPath,
      JSON.stringify({ repository: { default_branch: "main" } }),
    );
    assert.equal(
      await run(["--config", configPath], {
        ...env,
        GITHUB_HEAD_REF: "",
        GITHUB_REF_NAME: "main",
        GITHUB_BASE_REF: "",
        GITHUB_EVENT_NAME: "push",
      }),
      0,
    );
    assert.equal(loginCount, 3);
    assert.equal(protectedCookie, "spectra_session=example");
    assert.equal(foreignCookie, "");
    assert.equal(otherPortCookie, "");
    assert.equal(crossPortImageRequests, 0);
    assert.equal(received.length, 3);
    assert.equal(received[2].branch, "main");
    assert.equal(received[2].pullRequest, null);
    assert.deepEqual(
      { ...received[0], screenshots: undefined },
      {
        repository: "owner/repo",
        commit: "head-sha",
        branch: "feature",
        baseBranch: "main",
        defaultBranch: "main",
        pullRequest: 7,
        screenshots: undefined,
      },
    );
    assert.deepEqual(
      received[0].screenshots.map((s) => s.id),
      [
        "route:Foreign",
        "route:Other port",
        "route:Protected",
        "story:sample--one",
      ],
    );
    for (const screenshot of received[0].screenshots) {
      const png = Buffer.from(screenshot.image, "base64");
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal(png.readUInt32BE(16), 800);
      assert.equal(
        png.readUInt32BE(20),
        screenshot.id === "route:Protected"
          ? 1416
          : screenshot.id.startsWith("story:")
            ? 1216
            : 600,
      );
    }
  } finally {
    await Promise.all([unlink(configPath), unlink(eventPath)]);
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await new Promise<void>((resolve, reject) =>
      otherServer.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("rejects malformed or unsupported configuration", async () => {
  const path = `capture/.invalid-config-${process.pid}.yml`;
  try {
    await writeFile(
      path,
      "project: {name: test}\nscreenshots:\n  - name: Missing base\n    url: /relative\n",
    );
    await assert.rejects(loadConfig(path), /relative URLs require baseUrl/);
    await writeFile(path, "project: {name: test}\nscripts: {before: evil}\n");
    await assert.rejects(loadConfig(path));
  } finally {
    await unlink(path);
  }
});

test("rejects an empty Storybook index even when raw screenshots exist", async () => {
  const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        entries: {
          docs: { type: "docs", id: "docs", title: "Docs", name: "Guide" },
        },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}`;
  try {
    await assert.rejects(
      discoverTargets(
        {
          project: { name: "example" },
          storybook: {
            enabled: true,
            buildCommand: "npm run build-storybook",
            outputDirectory: "storybook-static",
          },
          baseUrl: url,
          screenshots: [{ name: "Home", url: "/", fullPage: true }],
          viewport: { width: 800, height: 600 },
        },
        url,
      ),
      /Storybook index contains no stories/,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
