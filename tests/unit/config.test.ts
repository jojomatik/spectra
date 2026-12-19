import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../capture/config";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function writeConfig(contents: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "spectra-config-test-"));
  temporaryDirectories.push(directory);
  const path = join(directory, "spectra.yml");
  await writeFile(path, contents);
  return path;
}

describe("loadConfig", () => {
  it("applies defaults to a raw URL-only project", async () => {
    const config = await loadConfig(
      await writeConfig(`
project:
  name: Example
screenshots:
  - name: Home
    url: https://example.test/
`),
    );

    expect(config.storybook).toBeUndefined();
    expect(config.viewport).toEqual({ width: 1280, height: 720 });
    expect(config.screenshots).toEqual([
      {
        name: "Home",
        url: "https://example.test/",
        fullPage: true,
      },
    ]);
  });

  it("rejects unknown configuration options", async () => {
    await expect(
      loadConfig(
        await writeConfig(`
project:
  name: Example
screenshots:
  - name: Home
    url: https://example.test/
automation:
  runShell: true
`),
      ),
    ).rejects.toThrow();
  });
});
