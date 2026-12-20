import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../capture/config";

const temporaryDirectories: string[] = [];
const credentialUrl = new URL("https://example.test/private");
credentialUrl.username = ["test", "user"].join("-");
credentialUrl.password = ["test", "secret"].join("-");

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

  it("accepts relative screenshot URLs with a valid base URL", async () => {
    const config = await loadConfig(
      await writeConfig(`
project:
  name: Example
baseUrl: https://example.test
screenshots:
  - name: Settings
    url: /settings
`),
    );

    expect(config.screenshots[0]).toMatchObject({
      name: "Settings",
      url: "/settings",
      fullPage: true,
    });
  });

  it.each([
    ["non-web protocol", "javascript:alert(1)"],
    ["credentials", credentialUrl.toString()],
  ])("rejects screenshot URLs containing %s", async (_description, url) => {
    await expect(
      loadConfig(
        await writeConfig(`
project:
  name: Example
screenshots:
  - name: Unsafe
    url: ${JSON.stringify(url)}
`),
      ),
    ).rejects.toThrow(/Invalid screenshot URL/);
  });

  it("requires a capture source when Storybook is disabled", async () => {
    await expect(
      loadConfig(
        await writeConfig(`
project:
  name: Example
storybook:
  enabled: false
`),
      ),
    ).rejects.toThrow(/Enable storybook or configure at least one screenshot/);
  });
});
