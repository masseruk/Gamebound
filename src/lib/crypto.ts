import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { env } from "./env";

let master: Buffer | null = null;

/** APP_SECRET wins; otherwise a key is created once in the config directory and kept there. */
function masterKey(): Buffer {
  if (master) return master;
  if (process.env.APP_SECRET) {
    if (process.env.APP_SECRET.length < 32) throw new Error("APP_SECRET must be at least 32 characters long.");
    master = Buffer.from(process.env.APP_SECRET, "utf8");
    return master;
  }
  const file = path.join(env.configDir, "secret.key");
  if (!existsSync(file)) {
    mkdirSync(env.configDir, { recursive: true });
    try {
      writeFileSync(file, randomBytes(48).toString("base64url"), { mode: 0o600, flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const text = readFileSync(file, "utf8").trim();
  if (text.length < 32) throw new Error(`The encryption key in ${file} is damaged.`);
  master = Buffer.from(text, "utf8");
  return master;
}

const derive = (purpose: string) => Buffer.from(hkdfSync("sha256", masterKey(), "gamebound", purpose, 32));

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derive("integration-secrets"), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function decryptJson<T>(envelope: string): T {
  const [version, iv, tag, body] = envelope.split(".");
  if (version !== "v1" || !iv || !tag || !body) throw new Error("Unrecognised secret format.");
  const decipher = createDecipheriv("aes-256-gcm", derive("integration-secrets"), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8")) as T;
}

/** Identifies the key without revealing it, so a restore can check it has the right one. */
export const keyFingerprint = () => createHash("sha256").update(derive("fingerprint")).digest("hex").slice(0, 16);
export const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(sha256(a)), y = Buffer.from(sha256(b));
  return timingSafeEqual(x, y);
}
