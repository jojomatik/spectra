import { createError, defineEventHandler } from "h3";
import { bootstrapAdmin, loginAccount } from "../../utils/auth";
import { sessionCookie, text } from "../../utils/spectra";
import { body, db, textSchema } from "../../utils/api";
import { z } from "zod";

export default defineEventHandler(async (event) => {
  const database = await db(event, true);
  const data = await body(
    event,
    4096,
    z.object({ username: textSchema(200), password: textSchema(1024) }),
  );
  const username = text(data.username, "username", 200);
  const password = text(data.password, "password", 1024);
  try {
    await bootstrapAdmin(
      database,
      process.env.SPECTRA_ADMIN_USERNAME ?? "",
      process.env.SPECTRA_ADMIN_PASSWORD ?? "",
    );
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage:
        "Admin bootstrap requires a username and a password of 12-1024 characters",
    });
  }
  const result = await loginAccount(database, username, password);
  if (result.status === "rate-limited")
    throw createError({
      statusCode: 429,
      statusMessage: "Too many login attempts",
    });
  if (result.status !== "ok")
    throw createError({
      statusCode: 401,
      statusMessage: "Invalid credentials",
    });
  sessionCookie(event, result.token, 7 * 24 * 60 * 60);
  return { user: result.user };
});
