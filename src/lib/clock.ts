import { readFileSync } from "node:fs";

let override: Date | null = null;

/** Every date-dependent rule reads the time here, so tests can move it. */
export function now(): Date {
  if (override) return new Date(override);
  const file = process.env.GAMEBOUND_TEST_CLOCK_FILE;
  if (file) {
    try {
      const value = new Date(readFileSync(file, "utf8").trim());
      if (!Number.isNaN(value.getTime())) return value;
    } catch { /* No file means real time. */ }
  }
  return new Date();
}

export function setClock(value: Date | string | null) {
  override = value === null ? null : new Date(value);
}
