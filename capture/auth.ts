import type { BrowserContext } from "playwright";
import type { CaptureConfig } from "./config.ts";

export function captureAuthentication(
  config: CaptureConfig,
  env: NodeJS.ProcessEnv,
):
  | { origin: string; login: (context: BrowserContext) => Promise<void> }
  | undefined {
  const username = env.SPECTRA_CAPTURE_USERNAME;
  const password = env.SPECTRA_CAPTURE_PASSWORD;
  if (!username && !password) return undefined;
  if (!username || !password || !config.baseUrl) {
    throw new Error(
      "SPECTRA_CAPTURE_USERNAME, SPECTRA_CAPTURE_PASSWORD and baseUrl are required for capture authentication",
    );
  }
  const origin = new URL(config.baseUrl).origin;
  const login = async (context: BrowserContext) => {
    const response = await fetch(new URL("/api/auth/login", origin), {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!response.ok)
      throw new Error(`Capture login failed with HTTP ${response.status}`);
    const cookieHeader = response.headers
      .getSetCookie()
      .find((header) => header.startsWith("spectra_session="));
    if (!cookieHeader)
      throw new Error("Capture login did not return a session cookie");
    const cookie = cookieHeader.split(";", 1)[0];
    const secure = cookieHeader
      .split(";")
      .some((part) => part.trim().toLowerCase() === "secure");
    if (secure && !origin.startsWith("https:")) {
      throw new Error("Capture login returned a Secure cookie over HTTP");
    }
    const value = cookie.slice("spectra_session=".length);
    if (!value)
      throw new Error("Capture login returned an empty session cookie");
    // Recreate a host-only cookie, ignoring any Domain supplied by the server.
    await context.addCookies([
      {
        name: "spectra_session",
        value,
        url: origin,
        httpOnly: true,
        secure,
        sameSite: "Strict",
      },
    ]);
  };
  return { origin, login };
}
