#!/usr/bin/env node
import { tsImport } from "tsx/esm/api";

const { run } = await tsImport("./cli.ts", import.meta.url);
run(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
