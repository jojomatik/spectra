import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";

const source: string = resolve("database/drizzle");
const scratch = mkdtempSync(
  join("node_modules", ".cache", "spectra-migration-check-"),
);
interface JournalEntry {
  idx: number;
  tag: string;
}

try {
  const journal: { entries: JournalEntry[] } = JSON.parse(
    readFileSync(join(source, "meta/_journal.json"), "utf8"),
  );
  if (!Array.isArray(journal.entries) || journal.entries.length === 0)
    throw new Error("Migration journal is empty");
  const tags = journal.entries.map((entry, index) => {
    if (entry.idx !== index || !/^\d{4}_[\w-]+$/.test(entry.tag))
      throw new Error(`Invalid migration journal entry ${index}`);
    readFileSync(join(source, `${entry.tag}.sql`));
    readFileSync(
      join(source, "meta", `${entry.tag.slice(0, 4)}_snapshot.json`),
    );
    return `${entry.tag}.sql`;
  });
  const sqlFiles = readdirSync(source)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  if (
    new Set(tags).size !== tags.length ||
    JSON.stringify(tags.slice().sort()) !== JSON.stringify(sqlFiles)
  )
    throw new Error("Migration SQL files and journal entries differ");

  cpSync(source, scratch, { recursive: true });
  const output = execFileSync(
    resolve("node_modules/.bin/drizzle-kit"),
    [
      "generate",
      "--dialect=postgresql",
      "--schema=./server/database/schema.ts",
      `--out=${relative(process.cwd(), scratch)}`,
    ],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CI: "true" },
    },
  );
  const generated = JSON.parse(
    readFileSync(join(scratch, "meta/_journal.json"), "utf8"),
  );
  if (
    JSON.stringify(generated) !== JSON.stringify(journal) ||
    !/No schema changes/i.test(output)
  )
    throw new Error(
      `Drizzle schema has uncommitted migration changes:\n${output}`,
    );
  console.log(
    `Migration journal and schema are consistent (${tags.length} migrations).`,
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
