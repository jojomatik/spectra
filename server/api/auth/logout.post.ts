import { defineEventHandler } from "h3";
import { deleteAuthSession } from "../../utils/auth";
import { sessionCookie } from "../../utils/spectra";
import { session } from "../../utils/api";

export default defineEventHandler(async (event) => {
  const { database, cookie } = await session(event, true);
  await deleteAuthSession(database, cookie);
  sessionCookie(event, "", 0);
  return { ok: true };
});
