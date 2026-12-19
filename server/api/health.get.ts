import { sql } from "drizzle-orm";
import { createError, defineEventHandler } from "h3";
import { db } from "../utils/api";

export default defineEventHandler(async (event) => {
  const database = await db(event);
  try {
    await database.execute(sql`SELECT 1`);
    return { ok: true };
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: "Database unavailable",
    });
  }
});
