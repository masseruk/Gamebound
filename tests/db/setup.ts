import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll } from "vitest";
import { ADMIN_URL, TEMPLATE } from "./global";

const name = `gamebound_t${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
const url = new URL(ADMIN_URL);
url.pathname = `/${name}`;
const dir = mkdtempSync(path.join(tmpdir(), "gamebound-"));
Object.assign(process.env, { DATABASE_URL: url.href, DATA_DIR: dir, APP_SECRET: "test-secret-test-secret-test-secret" });
delete process.env.MEDIA_DIR;

beforeAll(async () => {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  // Copying a template takes a brief exclusive lock, so parallel files take turns.
  await admin.query("select pg_advisory_lock(99)");
  await admin.query(`create database "${name}" template ${TEMPLATE}`);
  await admin.end();
});
afterAll(async () => {
  const { closeDb } = await import("@/db");
  await closeDb();
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists "${name}" with (force)`);
  await admin.end();
  rmSync(dir, { recursive: true, force: true });
});
