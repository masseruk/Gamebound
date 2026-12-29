import { DateTime, IANAZone } from "luxon";

/** `YYYY-MM-01`, always the user's local calendar month. */
export type MonthKey = string;

export const isTimezone = (zone: string) => IANAZone.isValidZone(zone);
export const local = (date: Date, tz: string) => DateTime.fromJSDate(date, { zone: tz });
export const monthKey = (date: Date, tz: string): MonthKey => local(date, tz).toFormat("yyyy-MM-01");
export const dayKey = (date: Date, tz: string) => local(date, tz).toISODate()!;

export function monthBounds(month: MonthKey, tz: string) {
  const start = DateTime.fromISO(month, { zone: tz }).startOf("month");
  return { start: start.toJSDate(), end: start.plus({ months: 1 }).toJSDate() };
}
export function dayBounds(day: string, tz: string) {
  const start = DateTime.fromISO(day, { zone: tz }).startOf("day");
  return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
}
export function yearBounds(year: number, tz: string) {
  const start = DateTime.fromObject({ year }, { zone: tz });
  return { start: start.toJSDate(), end: start.plus({ years: 1 }).toJSDate() };
}
export const addMonths = (month: MonthKey, n: number): MonthKey =>
  DateTime.fromISO(month, { zone: "utc" }).plus({ months: n }).toFormat("yyyy-MM-01");
export const monthLabel = (month: MonthKey, format = "LLLL yyyy") =>
  DateTime.fromISO(month, { zone: "utc", locale: "en-GB" }).toFormat(format);
export const monthOf = (month: MonthKey) => Number(month.slice(5, 7));
export const yearOf = (month: MonthKey) => Number(month.slice(0, 4));

/** Whole calendar days left in the month, counting today. */
export function daysRemaining(month: MonthKey, date: Date, tz: string) {
  const today = local(date, tz).startOf("day");
  const end = DateTime.fromISO(month, { zone: tz }).startOf("month").plus({ months: 1 });
  return Math.max(0, Math.round(end.diff(today, "days").days));
}

/** `<input type="datetime-local">` value to and from an instant in the user's timezone. */
export const toLocalInput = (date: Date, tz: string) => local(date, tz).toFormat("yyyy-MM-dd'T'HH:mm");
export function fromLocalInput(value: string, tz: string): Date | null {
  const parsed = DateTime.fromISO(value, { zone: tz });
  return parsed.isValid ? parsed.toJSDate() : null;
}

export const formatDate = (date: Date, tz: string, format = "d LLLL yyyy") =>
  local(date, tz).setLocale("en-GB").toFormat(format);
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes == null) return "Unknown";
  if (minutes < 1) return "0 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h >= 100 || m === 0 ? `${h.toLocaleString("en-GB")} h` : `${h} h ${m} min`;
}
export const formatHours = (minutes: number | null | undefined) =>
  minutes == null ? "Unknown" : minutes < 60 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(minutes < 600 ? 1 : 0).replace(/\.0$/, "")} h`;
