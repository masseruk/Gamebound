import { createWriteStream } from "node:fs";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { eq } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { runMigrations } from "@/db/migrate";
import { authSessions, users } from "@/db/schema";
import { env } from "@/lib/env";

const HELP = `Usage: gamebound <command>

  migrate                    Bring the database up to date
  backup [--no-media]        Make a backup now
  backups                    List backups
  verify <name>              Check every file in a backup
  restore <name> --yes       Replace the database with a backup. Stop the app and worker first
  export <file.json>         Write all of your data as JSON
  reset-password <user>      Set a new random password and sign out everywhere
  seed-demo                  Fill an empty development database with invented data`;

async function main() {
  const [command, ...rest] = process.argv.slice(2), flags = new Set(rest.filter((a) => a.startsWith("--"))), args = rest.filter((a) => !a.startsWith("--"));
  const need = (what: string) => { if (!args[0]) throw new Error(`Give the ${what}.\n\n${HELP}`); return args[0]; };
  const backups = () => import("@/modules/backup/service");
  switch (command) {
    case "migrate": await runMigrations(env.databaseUrl); console.log("The database is up to date."); break;
    case "backup": {
      const { createBackup } = await backups(), { getPrefs } = await import("@/modules/settings/service"), [admin] = await db.select().from(users).limit(1), prefs = admin && (await getPrefs(admin.id)).settings.backup;
      const { name } = await createBackup({ trigger: "manual", includeMedia: !flags.has("--no-media"), keep: prefs?.keep ?? 14 }); console.log(`Backup complete and checked: ${name}`); break;
    }
    case "backups": { const names = await (await backups()).listBackups(); console.log(names.join("\n") || "There are no backups."); break; }
    case "verify": { const problems = await (await backups()).verifyBackup(need("backup's name"), { deep: true }); if (problems.length) throw new Error(problems.join("\n")); console.log("Every file is present and undamaged."); break; }
    case "restore": {
      const name = need("backup's name");
      if (!flags.has("--yes")) throw new Error(`This replaces everything in the database with ${name}. Stop the app and worker, then run it again with --yes.`);
      const { manifest, keyMatches } = await (await backups()).restoreBackup(name);
      // A backup from an older version is brought up to date straight away.
      await runMigrations(env.databaseUrl);
      console.log(`Restored ${name}: ${Object.entries(manifest.counts).map(([k, n]) => `${n} ${k.replace(/_/g, " ")}`).join(", ")}.`);
      if (!keyMatches) console.log("The encryption key is different from the one used for this backup, so saved credentials cannot be read. Put back the original key, or connect each service again.");
      break;
    }
    case "export": {
      const file = need("file to write"), [user] = await db.select().from(users).limit(1);
      if (!user) throw new Error("There is no account yet.");
      await pipeline(Readable.from((await backups()).exportJson(user.id)), createWriteStream(file, { mode: 0o600 })); console.log(`Written to ${file}`); break;
    }
    case "reset-password": {
      const { setPassword } = await import("@/modules/auth/service"), [user] = await db.select().from(users).where(eq(users.username, need("user name").toLowerCase()));
      if (!user) throw new Error("There is no account with that user name.");
      const password = randomBytes(12).toString("base64url"); await setPassword(user.id, password); await db.delete(authSessions).where(eq(authSessions.userId, user.id));
      console.log(`New password: ${password}\nSign in with it, then change it in Settings.`); break;
    }
    case "seed-demo": { await runMigrations(env.databaseUrl); await (await import("./demo")).seedDemo({ log: (m) => console.log(m) }); console.log("Done. Sign in as demo with the password demo-password."); break; }
    default: console.log(HELP); if (command && command !== "help" && command !== "--help") process.exitCode = 1;
  }
}
main().catch((e) => { console.error((e as Error).message); process.exitCode = 1; }).finally(closeDb);
