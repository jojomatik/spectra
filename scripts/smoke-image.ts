import assert from "node:assert/strict";
import { chromium } from "playwright";

const target = process.env.SPECTRA_SMOKE_URL;
assert.ok(target, "SPECTRA_SMOKE_URL is required");

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const response = await page.goto(target, { waitUntil: "domcontentloaded" });
  assert.ok(response?.ok(), `Homepage returned HTTP ${response?.status()}`);
  const body = await page.locator("body").innerText();
  assert.ok(body.trim(), "Homepage rendered no visible content");
  assert.ok(await page.title(), "Homepage has no document title");
} finally {
  await browser.close();
}
