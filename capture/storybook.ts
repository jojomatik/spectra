import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, isAbsolute, relative, resolve } from "node:path";
import type { CaptureConfig } from "./config.ts";

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

async function build(command: string): Promise<void> {
  const args = command.trim().split(/\s+/);
  if (!args.length || args.some((arg) => !/^[\w./@:=+-]+$/.test(arg))) {
    throw new Error(
      "storybook.buildCommand must be a command and arguments without shell syntax",
    );
  }
  await new Promise<void>((done, fail) => {
    const child = spawn(args[0], args.slice(1), {
      stdio: "inherit",
      shell: false,
    });
    child.once("error", fail);
    child.once("exit", (code, signal) => {
      if (code === 0) done();
      else fail(new Error(`Storybook build failed (${signal || code})`));
    });
  });
}

export async function startStorybook(
  config: CaptureConfig,
): Promise<{ url?: string; close: () => Promise<void> }> {
  if (!config.storybook?.enabled) return { close: async () => {} };
  if (config.storybook.url)
    return { url: config.storybook.url, close: async () => {} };

  await build(config.storybook.buildCommand);
  const root = await realpath(resolve(config.storybook.outputDirectory));
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(
        new URL(request.url || "/", "http://localhost").pathname,
      );
      let file = await realpath(resolve(root, `.${path}`));
      const relativePath = relative(root, file);
      if (relativePath.startsWith("..") || isAbsolute(relativePath))
        throw new Error("Invalid path");
      if ((await stat(file)).isDirectory())
        file = await realpath(resolve(file, "index.html"));
      const finalPath = relative(root, file);
      if (finalPath.startsWith("..") || isAbsolute(finalPath))
        throw new Error("Invalid path");
      response.setHeader(
        "Content-Type",
        mimeTypes[extname(file).toLowerCase()] || "application/octet-stream",
      );
      createReadStream(file)
        .on("error", () => response.destroy())
        .pipe(response);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Could not start Storybook server");
  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: () =>
      new Promise<void>((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      ),
  };
}
