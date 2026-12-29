import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

/** An advisory lock makes it safe for the web and worker containers to start together. */
export async function runMigrations(url: string, folder = path.resolve(process.env.MIGRATIONS_DIR || "drizzle")) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock(727001)");
    await migrate(drizzle(client), { migrationsFolder: folder });
  } finally {
    await client.end();
  }
}
