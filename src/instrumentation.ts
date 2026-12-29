/** Runs once when the server starts, before it answers anything. Only one process at a time can migrate, so racing the worker is harmless. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production" || process.env.GAMEBOUND_READY) return;
  const [{ runMigrations }, { env }] = await Promise.all([import("@/db/migrate"), import("@/lib/env")]);
  await runMigrations(env.databaseUrl);
}
