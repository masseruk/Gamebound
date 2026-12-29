import { constants } from "node:fs";
import { access, mkdir } from "node:fs/promises";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { runMigrations } from "./migrate";

const codeOf = (e: unknown): string => {
  const { code, cause, errors } = (e ?? {}) as { code?: string; cause?: unknown; errors?: unknown[] };
  return code ?? (cause ? codeOf(cause) : errors?.length ? codeOf(errors[0]) : "");
};
/** What is stopping Gamebound from starting, for the person who installed it. Never includes a password or an address. */
export function explainStart(e: unknown): { title: string; help: string } {
  const code = codeOf(e);
  if (["28P01", "28000"].includes(code)) return {
    title: "The database refused the password",
    help: "The database keeps the password it was first created with. This happens when Gamebound is installed again with a different one. Put the first password back in the settings of all three parts of the app. If you have never used Gamebound and there is nothing to keep, you can instead uninstall it, delete the postgres folder inside its data folder, and install it again.",
  };
  if (["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "57P03", "57P01"].includes(code) || (e instanceof Error && /terminated|timeout/i.test(e.message))) return {
    title: "Waiting for the database",
    help: "This is normal for a minute after installing or restarting. If it stays like this, the database is not running: look at the log of the container called gamebound-db, or db.",
  };
  if (["EACCES", "EPERM", "EROFS", "ENOSPC"].includes(code)) return {
    title: code === "ENOSPC" ? "The disk is full" : "A data folder cannot be written to",
    help: code === "ENOSPC" ? "Free some space on the disk that holds Gamebound's data." : "Gamebound needs to write to its media, cache, config and backups folders. Check that they belong to the user set in PUID and PGID.",
  };
  if (code === "3D000") return { title: "The database does not exist", help: "Check that POSTGRES_DB is the same for every part of the app." };
  if (e instanceof Error && e.message.startsWith("DATABASE_URL is not set")) return { title: "The database is not configured", help: "Set POSTGRES_PASSWORD and DATABASE_HOST, or DATABASE_URL." };
  return { title: "Gamebound could not prepare its database", help: `The container's log has the details${code ? ` (code ${code})` : ""}. Nothing in your library has been removed.` };
}

/** Tries until the folders and the database are ready. A database that starts late is ordinary, above all after a reboot. */
export async function untilReady(onProblem: (p: ReturnType<typeof explainStart>) => void = () => undefined, pause = 3000) {
  for (let last = ""; ;) {
    try {
      for (const dir of [env.mediaDir, env.cacheDir, env.configDir, env.backupDir]) { await mkdir(dir, { recursive: true }); await access(dir, constants.W_OK); }
      return await runMigrations(env.databaseUrl);
    } catch (e) {
      const problem = explainStart(e);
      onProblem(problem);
      if (last !== problem.title) log.warn(problem.title, { code: codeOf(e), message: e instanceof Error ? e.message : String(e) });
      last = problem.title;
      await new Promise((r) => setTimeout(r, pause));
    }
  }
}
