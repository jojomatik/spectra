import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";

const root: string = process.cwd();
const workspace = resolve(root, `.capture-package-test-${process.pid}`);
const consumer = resolve(workspace, "consumer");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function command(
  program: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  return new Promise<string>((done, fail) => {
    const child = spawn(program, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let errors = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.on("error", fail);
    child.on("close", (code: number | null) => {
      if (code === 0) done(output);
      else fail(new Error(`${program} exited ${code}: ${errors}\n${output}`));
    });
  });
}

let received:
  | {
      repository: string;
      screenshots: Array<{ id: string; image: string }>;
    }
  | undefined;
const server = createServer(async (request, response) => {
  if (request.url === "/api/builds" && request.method === "POST") {
    assert.equal(
      request.headers.authorization,
      ["Bearer", "package-test-token"].join(" "),
    );
    let body = "";
    for await (const chunk of request) body += chunk;
    received = JSON.parse(body);
    response.writeHead(201, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        build: { id: 1, status: "approved", changeStatus: "changed" },
      }),
    );
  } else {
    response.writeHead(404).end();
  }
});

try {
  await mkdir(consumer, { recursive: true });
  const env = {
    ...process.env,
    TMPDIR: workspace,
    npm_config_cache: resolve(workspace, "npm-cache"),
  };
  const packed: unknown = JSON.parse(
    await command(
      npm,
      ["pack", "./capture", "--pack-destination", workspace, "--json"],
      root,
      env,
    ),
  );
  const packedPackages = Array.isArray(packed)
    ? packed
    : Object.values(packed as Record<string, unknown>);
  const [packageInfo] = packedPackages as Array<{
    name: string;
    filename: string;
    files: Array<{ path: string }>;
  }>;
  assert.ok(
    packageInfo,
    `npm pack returned no package: ${JSON.stringify(packed)}`,
  );
  assert.equal(packageInfo.name, "@jojomatik/spectra-capture");
  assert(!packageInfo.files.some((file) => file.path.includes(".test.")));
  await writeFile(
    resolve(consumer, "package.json"),
    JSON.stringify({
      name: "capture-consumer",
      private: true,
      version: "1.0.0",
    }),
  );
  await command(
    npm,
    [
      "install",
      "--save-dev",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      resolve(workspace, packageInfo.filename),
    ],
    consumer,
    env,
  );
  await writeFile(
    resolve(consumer, "build.mjs"),
    `
import { mkdir, writeFile } from "node:fs/promises";
await mkdir("static", { recursive: true });
await writeFile("static/index.json", JSON.stringify({entries: {one: {type:"story", id:"one", title:"Example", name:"One"}}}));
await writeFile("static/iframe.html", '<body class="sb-show-main">Consumer story</body>');
`,
  );
  await writeFile(
    resolve(consumer, "custom.yml"),
    `
project: {name: consumer}
storybook:
  enabled: true
  buildCommand: node build.mjs
  outputDirectory: static
`,
  );
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const output = await command(
    resolve(consumer, "node_modules/.bin/spectra-capture"),
    ["--config", "custom.yml"],
    consumer,
    {
      ...env,
      SPECTRA_URL: `http://127.0.0.1:${address.port}`,
      SPECTRA_TOKEN: "package-test-token",
      GITHUB_REPOSITORY: "owner/consumer",
      GITHUB_SHA: "abc123",
      GITHUB_REF_NAME: "main",
      GITHUB_DEFAULT_BRANCH: "main",
      GITHUB_EVENT_PATH: "",
    },
  );
  assert.match(output, /Build 1: changed/);
  assert.ok(received);
  assert.equal(received.repository, "owner/consumer");
  assert.equal(received.screenshots.length, 1);
  const [screenshot] = received.screenshots;
  assert.ok(screenshot);
  assert.deepEqual(
    received.screenshots.map((item) => item.id),
    ["story:one"],
  );
  assert.equal(
    Buffer.from(screenshot.image, "base64").subarray(1, 4).toString(),
    "PNG",
  );
  assert.match(
    await readFile(resolve(consumer, "static/iframe.html"), "utf8"),
    /Consumer story/,
  );
  console.log(
    "Packed CLI installed and captured successfully in a separate consumer project.",
  );
} finally {
  if (server.listening)
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  await rm(workspace, { recursive: true, force: true });
}
