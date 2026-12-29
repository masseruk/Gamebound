const SECRET_KEYS = /pass|secret|token|key|authorization|cookie|endpoint/i;
const SECRET_PARAMS = /([?&](?:key|token|client_secret|access_token|password)=)[^&\s"]+/gi;
const BEARER = /\b(Bearer|Basic)\s+[\w.~+/=-]+/gi;

export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.replace(SECRET_PARAMS, "$1[redacted]").replace(BEARER, "$1 [redacted]");
  if (value instanceof Error) return { name: value.name, message: redact(value.message), stack: redact(value.stack ?? "") };
  if (value === null || typeof value !== "object" || depth > 4) return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "[redacted]" : redact(v, depth + 1)]));
}

const LEVELS = ["info", "warn", "error", "silent"];
function write(level: "info" | "warn" | "error", message: string, data?: unknown) {
  if (LEVELS.indexOf(level) < LEVELS.indexOf(process.env.LOG_LEVEL ?? "info")) return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, message, ...(data === undefined ? {} : { data: redact(data) }) });
  (level === "error" ? console.error : console.log)(line);
}
export const log = {
  info: (m: string, d?: unknown) => write("info", m, d),
  warn: (m: string, d?: unknown) => write("warn", m, d),
  error: (m: string, d?: unknown) => write("error", m, d),
};
