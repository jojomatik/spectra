import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./server/database/schema.ts",
  out: "./drizzle",
  driver: "pglite",
  dbCredentials: {
    url: process.env.PGLITE_DATA_DIR ?? ".data/spectra",
  },
  strict: true,
  verbose: true,
});
