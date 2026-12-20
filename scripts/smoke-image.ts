import assert from "node:assert/strict";
import { chromium } from "playwright";

const target = process.env.SPECTRA_SMOKE_URL;
const username = process.env.SPECTRA_SMOKE_USERNAME;
const password = process.env.SPECTRA_SMOKE_PASSWORD;
assert.ok(target, "SPECTRA_SMOKE_URL is required");
assert.ok(username, "SPECTRA_SMOKE_USERNAME is required");
assert.ok(password, "SPECTRA_SMOKE_PASSWORD is required");

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const response = await page.goto(target, { waitUntil: "domcontentloaded" });
  assert.ok(response?.ok(), `Homepage returned HTTP ${response?.status()}`);
  await page.getByRole("heading", { name: "Welcome back" }).waitFor();
  await page.getByRole("textbox", { name: "Username" }).fill(username);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  assert.match(await page.title(), /Overview/);
  const screenshot = process.env.SPECTRA_SMOKE_SCREENSHOT;
  if (screenshot)
    await page.screenshot({
      path: screenshot,
      fullPage: true,
      animations: "disabled",
    });
} finally {
  await browser.close();
}
