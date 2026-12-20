import { createError, getCookie, type H3Event } from "h3";
import { findAuthSession } from "../utils/auth";
import { initializeDatabase, withSessionIdentity } from "../utils/database";

const adapter = {
  async getDatabase() {
    return (await initializeDatabase()).database;
  },

  async authorize(event: H3Event) {
    const database = await this.getDatabase();
    const user = await findAuthSession(
      database,
      getCookie(event, "spectra_session") ?? "",
    );
    if (!user)
      throw createError({
        statusCode: 401,
        statusMessage: "Authentication required",
      });
    if (user.role !== "admin")
      throw createError({
        statusCode: 403,
        statusMessage: "Admin access required",
      });
    return user;
  },

  async withIdentity<T>(
    userId: string,
    operation: Parameters<typeof withSessionIdentity<T>>[2],
  ) {
    const database = await this.getDatabase();
    return withSessionIdentity(database, userId, operation);
  },
};

export default adapter;
