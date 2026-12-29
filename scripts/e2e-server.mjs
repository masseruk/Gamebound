// Starts a production build on its own empty database for the browser tests: node scripts/e2e-server.mjs <port> [demo]
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";

const [port, demo] = process.argv.slice(2), name = `gamebound_e2e_${port}`, admin = process.env.TEST_DATABASE_ADMIN_URL ?? "postgresql://gamebound@127.0.0.1:55432/postgres";
const root = path.join(os.tmpdir(), name), url = new URL(admin); url.pathname = `/${name}`;
if (!existsSync(".next/standalone/server.js") || !existsSync("dist/worker.mjs")) throw new Error("Run npm run build first.");
const db = new pg.Client({ connectionString: admin }); await db.connect();
await db.query(`drop database if exists ${name} with (force)`); await db.query(`create database ${name}`); await db.end();
rmSync(root, { recursive: true, force: true }); mkdirSync(path.join(root, "watch"), { recursive: true });
cpSync("public", ".next/standalone/public", { recursive: true }); cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
const env = { ...process.env, DATABASE_URL: url.href, DATA_DIR: root, MIGRATIONS_DIR: path.resolve("drizzle"), PORT: port, HOSTNAME: "127.0.0.1", BASE_URL: `http://127.0.0.1:${port}`, GAMEBOUND_TEST_CLOCK_FILE: path.join(root, "clock"), LOG_LEVEL: "info" };
const cli = (...a) => { const r = spawnSync("node", ["dist/cli.mjs", ...a], { env: { ...env, NODE_ENV: "development" }, stdio: "inherit" }); if (r.status) process.exit(r.status); };
cli("migrate"); if (demo) cli("seed-demo");
const children = [["dist/worker.mjs"], [".next/standalone/server.js"]].map((a) => spawn("node", a, { env: { ...env, NODE_ENV: "production" }, stdio: "inherit" }));
const stop = () => { children.forEach((c) => c.kill("SIGTERM")); setTimeout(() => process.exit(0), 500); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
children.forEach((c) => c.on("exit", (code) => { if (code) { console.error("A server process stopped."); stop(); } }));
