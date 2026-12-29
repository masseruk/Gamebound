import { execFileSync } from "node:child_process";
import { Client } from "pg";
import { runMigrations } from "@/db/migrate";

export const ADMIN_URL = process.env.TEST_DATABASE_URL ?? "postgres://gamebound@127.0.0.1:55432/postgres";
export const TEMPLATE = "gamebound_template";

/** Migrations run once into a template; each test file then gets its own quick copy. */
export default async function setup() {
  const connect = async () => { const c = new Client({ connectionString: ADMIN_URL }); await c.connect(); return c; };
  let admin = await connect().catch(() => null);
  if (!admin) { execFileSync("scripts/test-db.sh", ["start"], { stdio: "inherit" }); admin = await connect(); }
  const old = await admin.query("select datname from pg_database where datname like 'gamebound\\_t%'");
  for (const { datname } of old.rows) await admin.query(`drop database if exists "${datname}" with (force)`);
  await admin.query(`create database ${TEMPLATE}`);
  await admin.end();
  const url = new URL(ADMIN_URL);
  url.pathname = `/${TEMPLATE}`;
  await runMigrations(url.href);
}
