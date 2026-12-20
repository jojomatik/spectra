import { chromium, type BrowserContext } from "playwright";
import { z } from "zod";
import type { CaptureConfig } from "./config.ts";
import { validatePng } from "./limits.ts";

export type Screenshot = { id: string; name: string; image: string };
type Target = { id: string; name: string; url: string; fullPage: boolean };

const indexSchema = z.object({
  entries: z.record(
    z.string(),
    z
      .object({
        type: z.string(),
        id: z.string().min(1),
        title: z.string(),
        name: z.string(),
      })
      .passthrough(),
  ),
});

function directoryUrl(url: string): string {
  const value = new URL(url);
  value.pathname = `${value.pathname.replace(/\/+$/, "")}/`;
  value.search = "";
  value.hash = "";
  return value.href;
}

export async function discoverTargets(
  config: CaptureConfig,
  storybookUrl?: string,
): Promise<Target[]> {
  const targets: Target[] = [];
  if (config.storybook?.enabled) {
    if (!storybookUrl)
      throw new Error("Storybook URL is required for discovery");
    const root = directoryUrl(storybookUrl);
    const response = await fetch(new URL("index.json", root), {
      redirect: "error",
    });
    if (!response.ok)
      throw new Error(`Storybook index returned HTTP ${response.status}`);
    const index = indexSchema.parse(await response.json());
    for (const story of Object.values(index.entries)) {
      if (story.type !== "story") continue;
      const url = new URL("iframe.html", root);
      url.searchParams.set("id", story.id);
      url.searchParams.set("viewMode", "story");
      targets.push({
        id: `story:${story.id}`,
        name: `${story.title} / ${story.name}`,
        url: url.href,
        fullPage: true,
      });
    }
    if (!targets.length) throw new Error("Storybook index contains no stories");
  }
  for (const screenshot of config.screenshots) {
    targets.push({
      id: `route:${screenshot.id ?? screenshot.name}`,
      name: screenshot.name,
      url: new URL(screenshot.url, config.baseUrl).href,
      fullPage: screenshot.fullPage,
    });
  }
  if (!targets.length) throw new Error("No stories or routes found");
  const ids = new Set<string>();
  for (const target of targets) {
    if (ids.has(target.id))
      throw new Error(`Duplicate screenshot identifier: ${target.id}`);
    ids.add(target.id);
  }
  return targets.sort((a, b) => a.id.localeCompare(b.id, "en"));
}

export async function captureTargets(
  config: CaptureConfig,
  targets: Target[],
  authenticate?: {
    origin: string;
    login: (context: BrowserContext) => Promise<void>;
  },
): Promise<Screenshot[]> {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.SPECTRA_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  try {
    const screenshots: Screenshot[] = [];
    for (const target of targets) {
      const context = await browser.newContext({
        viewport: config.viewport,
        deviceScaleFactor: 1,
      });
      try {
        if (
          authenticate &&
          new URL(target.url).origin === authenticate.origin
        ) {
          const origin = new URL(authenticate.origin);
          await context.route("**/*", (route) => {
            const requestUrl = new URL(route.request().url());
            if (
              requestUrl.hostname === origin.hostname &&
              requestUrl.origin !== origin.origin
            ) {
              return route.abort();
            }
            return route.continue();
          });
          await authenticate.login(context);
        }
        const page = await context.newPage();
        try {
          const response = await page.goto(target.url, {
            waitUntil: "load",
            timeout: 30000,
          });
          if (!response || !response.ok())
            throw new Error(
              `Page returned HTTP ${response?.status() ?? "no response"}`,
            );
          if (target.id.startsWith("story:")) {
            await page.waitForFunction(
              () => document.body.classList.contains("sb-show-main"),
              undefined,
              { timeout: 30000 },
            );
          }
          await page.evaluate(() => document.fonts.ready);
          await page
            .waitForLoadState("networkidle", { timeout: 5000 })
            .catch(() => undefined);
          const image = await page.screenshot({
            type: "png",
            fullPage: target.fullPage,
            animations: "disabled",
          });
          validatePng(image, target.id, target.name);
          screenshots.push({
            id: target.id,
            name: target.name,
            image: image.toString("base64"),
          });
        } catch (error) {
          throw new Error(
            `Capture failed for ${target.id}: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
          );
        } finally {
          await page.close();
        }
      } finally {
        await context.close();
      }
    }
    return screenshots;
  } finally {
    await browser.close();
  }
}
