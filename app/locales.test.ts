import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";

type Messages = { [key: string]: string | Messages };
const load = (locale: string): Messages =>
  JSON.parse(readFileSync(`locales/${locale}.json`, "utf8")) as Messages;

function flatten(messages: Messages, prefix = ""): Record<string, string> {
  return Object.fromEntries(
    Object.entries(messages).flatMap(([key, value]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return typeof value === "string"
        ? [[path, value]]
        : Object.entries(flatten(value, path));
    }),
  );
}

function vueFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory()
      ? vueFiles(path)
      : entry.name.endsWith(".vue")
        ? [path]
        : [];
  });
}

test("English and German messages have matching keys and placeholders", () => {
  const en = flatten(load("en"));
  const de = flatten(load("de"));
  assert.deepEqual(Object.keys(en).sort(), Object.keys(de).sort());
  for (const key of Object.keys(en)) {
    const placeholders = (value: string) =>
      [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    assert.deepEqual(placeholders(en[key]!), placeholders(de[key]!), key);
  }
});

test("UI translation references and dynamic statuses exist in both locales", () => {
  const keys = new Set<string>();
  for (const file of vueFiles("app")) {
    const contents = readFileSync(file, "utf8");
    for (const match of contents.matchAll(/\b(?:\$t|t)\(\s*["']([\w.]+)["']/g))
      keys.add(match[1]!);
  }
  for (const status of [
    "changed",
    "unchanged",
    "approved",
    "rejected",
    "added",
    "removed",
    "pending",
  ])
    keys.add(`status.${status}`);
  for (const locale of ["en", "de"]) {
    const messages = flatten(load(locale));
    for (const key of keys)
      assert.ok(messages[key], `${locale}: missing ${key}`);
  }
});
