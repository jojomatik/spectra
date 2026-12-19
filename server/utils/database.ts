import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import { schema } from "../database/schema";

const migrationFolder = resolve(process.cwd(), "database/drizzle");

export async function createDatabase(
  dataDirectory: string | null,
  migrationsFolder = migrationFolder,
) {
  if (dataDirectory) await mkdir(dataDirectory, { recursive: true });

  const client = dataDirectory ? new PGlite(dataDirectory) : new PGlite();
  await client.waitReady;
  const database = drizzle(client, { schema });
  try {
    await migrate(database, { migrationsFolder });
    return { client, database };
  } catch (error) {
    await client.close();
    throw error;
  }
}

let initialization: ReturnType<typeof createDatabase> | undefined;

export function initializeDatabase() {
  const directory = process.env.PGLITE_DATA_DIR ?? ".data/spectra";
  return (initialization ??= createDatabase(
    directory === ":memory:" ? null : resolve(directory),
  ));
}

export type Database = Awaited<ReturnType<typeof createDatabase>>["database"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function withSessionIdentity<T>(
  database: Database,
  userId: string,
  operation: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  return database.transaction(async (transaction) => {
    await transaction.execute(
      sql`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`,
    );
    await transaction.execute(sql`SET LOCAL ROLE spectra_app`);
    return operation(transaction);
  });
}
