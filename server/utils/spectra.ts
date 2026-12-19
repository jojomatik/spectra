import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import {
  createError,
  getCookie,
  getHeader,
  getRequestURL,
  setCookie,
  type H3Event,
} from "h3";

const scrypt = promisify(scryptCallback);
const { Pool } = pg;
let pool: pg.Pool | undefined;

export function db(): pg.Pool {
  if (!process.env.DATABASE_URL)
    throw createError({
      statusCode: 503,
      statusMessage: "DATABASE_URL is not configured",
    });
  return (pool ??= new Pool({ connectionString: process.env.DATABASE_URL }));
}

export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const token = () => randomBytes(32).toString("base64url");
export { randomUUID };

export async function bootstrap(): Promise<void> {
  if (
    (await db().query("SELECT 1 FROM spectra_admin WHERE singleton = true"))
      .rowCount
  )
    return;
  const username = process.env.SPECTRA_ADMIN_USERNAME;
  const password = process.env.SPECTRA_ADMIN_PASSWORD;
  if (
    !username ||
    username.length > 200 ||
    !password ||
    password.length < 12 ||
    password.length > 1024
  ) {
    throw createError({
      statusCode: 503,
      statusMessage:
        "Admin bootstrap requires a username and a password of 12-1024 characters",
    });
  }
  const salt = randomBytes(16).toString("hex");
  const key = (await scrypt(password, salt, 64)) as Buffer;
  await db().query(
    "INSERT INTO spectra_admin (singleton, username, password_hash) VALUES (true, $1, $2) ON CONFLICT (singleton) DO NOTHING",
    [username, `${salt}:${key.toString("hex")}`],
  );
}

export async function checkPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [salt, encoded] = stored.split(":");
  if (!salt || !encoded || !/^[a-f0-9]{128}$/.test(encoded)) return false;
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  return timingSafeEqual(actual, Buffer.from(encoded, "hex"));
}

export function sessionCookie(
  event: H3Event,
  value: string,
  maxAge: number,
): void {
  setCookie(event, "spectra_session", value, {
    httpOnly: true,
    secure: process.env.SPECTRA_SECURE_COOKIE !== "false",
    sameSite: "strict",
    path: "/",
    maxAge,
  });
}

export async function requireSession(event: H3Event): Promise<string> {
  const value = getCookie(event, "spectra_session");
  if (!value || !/^[\w-]{43}$/.test(value))
    throw createError({
      statusCode: 401,
      statusMessage: "Authentication required",
    });
  const result = await db().query(
    "SELECT a.username FROM spectra_sessions s CROSS JOIN spectra_admin a WHERE s.token_hash = $1 AND s.expires_at > now() AND a.singleton = true",
    [hash(value)],
  );
  if (!result.rowCount)
    throw createError({
      statusCode: 401,
      statusMessage: "Authentication required",
    });
  return result.rows[0].username as string;
}

export function checkOrigin(event: H3Event): void {
  const origin = getHeader(event, "origin");
  if (!origin) return;
  const expected =
    process.env.SPECTRA_PUBLIC_ORIGIN ?? getRequestURL(event).origin;
  if (origin !== expected)
    throw createError({
      statusCode: 403,
      statusMessage: "Cross-origin request rejected",
    });
}

export async function jsonBody(
  event: H3Event,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      getHeader(event, "content-type") ?? "",
    )
  ) {
    throw createError({
      statusCode: 415,
      statusMessage: "Expected application/json",
    });
  }
  const declared = Number(getHeader(event, "content-length") ?? 0);
  if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes)
    throw createError({ statusCode: 413, statusMessage: "Request too large" });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of event.node.req) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += data.length;
    if (size > maxBytes)
      throw createError({
        statusCode: 413,
        statusMessage: "Request too large",
      });
    chunks.push(data);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid JSON object",
    });
  }
}

export function text(value: unknown, name: string, max = 500): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    value.includes("\0")
  ) {
    throw createError({ statusCode: 400, statusMessage: `Invalid ${name}` });
  }
  return value;
}

export function png(value: unknown): { bytes: Buffer; image: PNG } {
  if (
    typeof value !== "string" ||
    value.length > 7_000_000 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      value,
    )
  ) {
    throw createError({ statusCode: 400, statusMessage: "Invalid PNG base64" });
  }
  const bytes = Buffer.from(value, "base64");
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (
    bytes.length < 33 ||
    bytes.length > 5_000_000 ||
    !bytes.subarray(0, 8).equals(signature) ||
    bytes.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw createError({ statusCode: 400, statusMessage: "Invalid PNG" });
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (
    !width ||
    !height ||
    width > 4096 ||
    height > 4096 ||
    width * height > 8_000_000
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: "PNG dimensions exceed limits",
    });
  }
  try {
    return { bytes, image: PNG.sync.read(bytes) };
  } catch {
    throw createError({ statusCode: 400, statusMessage: "Invalid PNG" });
  }
}

export function compare(
  current: PNG,
  baselineBytes: Buffer | null,
): {
  status: string;
  diffPixels: number;
  diffPercentage: number;
  diff: Buffer | null;
} {
  if (!baselineBytes)
    return {
      status: "added",
      diffPixels: current.width * current.height,
      diffPercentage: 100,
      diff: null,
    };
  const baseline = PNG.sync.read(baselineBytes);
  const width = Math.max(current.width, baseline.width);
  const height = Math.max(current.height, baseline.height);
  // Individually valid images can have incompatible aspect ratios.
  if (width * height > 8_000_000)
    throw createError({
      statusCode: 400,
      statusMessage: "Comparison dimensions exceed limits",
    });
  const a = new PNG({ width, height });
  const b = new PNG({ width, height });
  PNG.bitblt(current, a, 0, 0, current.width, current.height, 0, 0);
  PNG.bitblt(baseline, b, 0, 0, baseline.width, baseline.height, 0, 0);
  const diff = new PNG({ width, height });
  pixelmatch(a.data, b.data, diff.data, width, height, {
    threshold: 0,
    includeAA: true,
  });
  let diffPixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const outside =
        x >= current.width ||
        y >= current.height ||
        x >= baseline.width ||
        y >= baseline.height;
      if (
        outside ||
        a.data[offset] !== b.data[offset] ||
        a.data[offset + 1] !== b.data[offset + 1] ||
        a.data[offset + 2] !== b.data[offset + 2] ||
        a.data[offset + 3] !== b.data[offset + 3]
      ) {
        diffPixels++;
        diff.data[offset] = 255;
        diff.data[offset + 1] = 0;
        diff.data[offset + 2] = 0;
        diff.data[offset + 3] = 255;
      }
    }
  }
  const changed =
    diffPixels > 0 ||
    current.width !== baseline.width ||
    current.height !== baseline.height;
  return {
    status: changed ? "changed" : "unchanged",
    diffPixels,
    diffPercentage: (diffPixels / (width * height)) * 100,
    diff: changed ? PNG.sync.write(diff) : null,
  };
}

export function overlay(currentBytes: Buffer, baselineBytes: Buffer): Buffer {
  const current = PNG.sync.read(currentBytes);
  const baseline = PNG.sync.read(baselineBytes);
  const width = Math.max(current.width, baseline.width);
  const height = Math.max(current.height, baseline.height);
  const a = new PNG({ width, height });
  const b = new PNG({ width, height });
  PNG.bitblt(current, a, 0, 0, current.width, current.height, 0, 0);
  PNG.bitblt(baseline, b, 0, 0, baseline.width, baseline.height, 0, 0);
  for (let i = 0; i < a.data.length; i++)
    a.data[i] = Math.round((a.data[i]! + b.data[i]!) / 2);
  return PNG.sync.write(a);
}

export function buildJSON(row: Record<string, unknown>) {
  return {
    id: row.id,
    projectId: row.project_id,
    repository: row.repository,
    commit: row.commit_sha,
    branch: row.branch,
    baseBranch: row.base_branch,
    defaultBranch: row.default_branch,
    pullRequest: row.pull_request,
    status: row.status,
    changeStatus: row.change_status,
    createdAt: row.created_at,
  };
}
export function screenshotJSON(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    reviewStatus: row.review_status,
    diffPixels: row.diff_pixels,
    diffPercentage: row.diff_percentage,
    width: row.width,
    height: row.height,
  };
}
