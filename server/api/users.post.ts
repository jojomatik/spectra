import { createError, defineEventHandler, setResponseStatus } from "h3";
import { createAuthUser } from "../utils/auth";
import { text } from "../utils/spectra";
import { body, forbidden, session, textSchema } from "../utils/api";
import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { database, user } = await session(event, true);
  if (user.role !== "admin") throw forbidden();
  const data = await body(
    event,
    4096,
    z.object({
      username: textSchema(200),
      password: textSchema(1024).refine((value) => value.length >= 12),
      role: z.enum(["admin", "user"]).optional(),
    }),
  );
  const username = text(data.username, "username", 200);
  const password = text(data.password, "password", 1024);
  if (
    password.length < 12 ||
    (data.role !== undefined && data.role !== "user" && data.role !== "admin")
  )
    throw createError({ statusCode: 400, statusMessage: "Invalid user" });
  const created = await createAuthUser(
    database,
    user.id,
    username,
    password,
    data.role === "admin" ? "admin" : "user",
  ).catch((error: unknown) => {
    const cause = error instanceof Error ? error.cause : undefined;
    if (
      cause &&
      typeof cause === "object" &&
      "code" in cause &&
      cause.code === "23505"
    )
      throw createError({
        statusCode: 409,
        statusMessage: "Username already exists",
      });
    throw error;
  });
  setResponseStatus(event, 201);
  return { user: created };
});
