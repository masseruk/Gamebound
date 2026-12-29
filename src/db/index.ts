import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, types } from "pg";
import { env } from "@/lib/env";
import * as schema from "./schema";

// bigint sums and counts fit comfortably in a double for this application.
types.setTypeParser(20, Number);
types.setTypeParser(1700, Number);

const store = globalThis as unknown as { gbPool?: Pool };

export function pool(): Pool {
  if (!store.gbPool) {
    store.gbPool = new Pool({ connectionString: env.databaseUrl, max: Number(process.env.DATABASE_POOL || 8) });
    store.gbPool.on("error", (e) => console.error("Database connection lost:", e.message));
  }
  return store.gbPool;
}

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Either the database or an open transaction. */
export type Q = Db | Tx;

let instance: Db | undefined;
/** Connects on first use, so importing a module never needs a database. */
export const db: Db = new Proxy({} as Db, {
  get(_, key) {
    instance ??= drizzle(pool(), { schema });
    const value = Reflect.get(instance, key);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export async function closeDb() {
  await store.gbPool?.end();
  store.gbPool = undefined;
  instance = undefined;
}

export { schema };
