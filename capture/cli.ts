#!/usr/bin/env node
import { resolve } from "node:path";
import { realpathSync } from "node:fs";
import { z } from "zod";
import { loadConfig } from "./config.ts";
import { captureTargets, discoverTargets } from "./capture.ts";
import { githubMetadata } from "./metadata.ts";
import { captureAuthentication } from "./auth.ts";
import { startStorybook } from "./storybook.ts";
import { serializeBuild } from "./limits.ts";

const resultSchema = z.object({
  build: z.object({
    id: z.union([z.string(), z.number()]),
    status: z.enum(["approved", "rejected", "changed", "unchanged"]),
    changeStatus: z.enum(["changed", "unchanged"]),
  }),
});

export async function run(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  let configPath = "spectra.yml";
  if (args.length) {
    if (args.length !== 2 || args[0] !== "--config" || !args[1]) {
      throw new Error("Usage: spectra-capture [--config spectra.yml]");
    }
    configPath = args[1];
  }
  if (!env.SPECTRA_URL || !env.SPECTRA_TOKEN)
    throw new Error("SPECTRA_URL and SPECTRA_TOKEN are required");
  const server = new URL(env.SPECTRA_URL);
  if (
    !["http:", "https:"].includes(server.protocol) ||
    server.username ||
    server.password
  ) {
    throw new Error("SPECTRA_URL must be an HTTP(S) URL without credentials");
  }
  const config = await loadConfig(resolve(configPath));
  const metadata = await githubMetadata(env);
  const authenticate = captureAuthentication(config, env);
  const storybook = await startStorybook(config);
  let screenshots;
  try {
    screenshots = await captureTargets(
      config,
      await discoverTargets(config, storybook.url),
      authenticate,
    );
  } finally {
    await storybook.close();
  }
  const body = serializeBuild(metadata, screenshots);
  const response = await fetch(new URL("/api/builds", server), {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Authorization: ["Bearer", env.SPECTRA_TOKEN].join(" "),
    },
    body,
  });
  if (!response.ok)
    throw new Error(`Build upload failed with HTTP ${response.status}`);
  const result = resultSchema.parse(await response.json());
  console.log(`Build ${result.build.id}: ${result.build.changeStatus}`);
  return result.build.status === "approved" ||
    result.build.changeStatus === "unchanged"
    ? 0
    : 1;
}

if (
  process.argv[1] &&
  realpathSync(resolve(process.argv[1])) === realpathSync(import.meta.filename)
) {
  run(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
