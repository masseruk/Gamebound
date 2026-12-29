import { and, asc, eq, sql } from "drizzle-orm";
import { db, type Q } from "@/db";
import { monthlyThemes, themeAssignments } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { monthOf, type MonthKey } from "@/lib/time";
import { emptyFilters, type SelectionFilters, type ThemeSnapshot } from "./types";

const STARTERS: { name: string; description: string; filters: Partial<SelectionFilters>; repeatMonth?: number }[] = [
  { name: "Horror October", description: "Something to leave the lights on for.", filters: { themes: ["Horror"] }, repeatMonth: 10 },
  { name: "Retro November", description: "Released before 2000.", filters: { yearTo: 1999 }, repeatMonth: 11 },
  { name: "Indie", description: "Small teams, big ideas.", filters: { genres: ["Indie"] } },
  { name: "First-person shooters", description: "Look down the sights.", filters: { genres: ["Shooter", "FPS"] } },
  { name: "Under ten hours", description: "Finished in a few evenings.", filters: { lengthMax: 600, includeUnknownLength: false } },
  { name: "PlayStation 2 classics", description: "The library that would not end.", filters: { platforms: ["PlayStation 2"] } },
  { name: "The year I was born", description: "As old as you are. Set your birth year in Settings.", filters: { birthYear: true } },
];

/** Starter themes are saved switched off, so a new installation draws from the whole library until the user says otherwise. */
export async function seedThemes(userId: string, q: Q) {
  await q.insert(monthlyThemes).values(STARTERS.map((t) => ({
    userId, name: t.name, description: t.description, repeatMonth: t.repeatMonth ?? null, enabled: false, filters: { ...emptyFilters(), ...t.filters },
  })));
}

export const listThemes = (userId: string) => db.select().from(monthlyThemes).where(eq(monthlyThemes.userId, userId)).orderBy(asc(monthlyThemes.name));
export const listAssignments = (userId: string) => db.select().from(themeAssignments).where(eq(themeAssignments.userId, userId));

/** A theme assigned to this exact month wins over one that repeats every year. */
export async function themeForMonth(userId: string, month: MonthKey, q: Q = db): Promise<ThemeSnapshot | null> {
  const [assigned] = await q.select({ theme: monthlyThemes }).from(themeAssignments)
    .innerJoin(monthlyThemes, eq(monthlyThemes.id, themeAssignments.themeId))
    .where(and(eq(themeAssignments.userId, userId), eq(themeAssignments.month, month)));
  const theme = assigned?.theme ?? (await q.select().from(monthlyThemes)
    .where(and(eq(monthlyThemes.userId, userId), eq(monthlyThemes.enabled, true), eq(monthlyThemes.repeatMonth, monthOf(month)))))[0];
  return theme ? { id: theme.id, name: theme.name, description: theme.description, filters: { ...emptyFilters(), ...theme.filters } } : null;
}

export async function saveTheme(userId: string, input: { id?: string; name: string; description: string | null; filters: SelectionFilters; repeatMonth: number | null; enabled: boolean }) {
  return db.transaction(async (tx) => {
    // Only one theme can repeat in a given month; the newest choice takes the slot.
    if (input.repeatMonth) await tx.update(monthlyThemes).set({ repeatMonth: null })
      .where(and(eq(monthlyThemes.userId, userId), eq(monthlyThemes.repeatMonth, input.repeatMonth), input.id ? sql`${monthlyThemes.id} <> ${input.id}` : undefined));
    const { id, ...values } = input;
    if (!id) return (await tx.insert(monthlyThemes).values({ userId, ...values }).returning())[0];
    const [row] = await tx.update(monthlyThemes).set(values).where(and(eq(monthlyThemes.id, id), eq(monthlyThemes.userId, userId))).returning();
    if (!row) throw new UserError("That theme no longer exists.");
    return row;
  });
}
export const deleteTheme = (userId: string, id: string) => db.delete(monthlyThemes).where(and(eq(monthlyThemes.id, id), eq(monthlyThemes.userId, userId)));

export async function assignTheme(userId: string, month: MonthKey, themeId: string | null) {
  if (!themeId) return void (await db.delete(themeAssignments).where(and(eq(themeAssignments.userId, userId), eq(themeAssignments.month, month))));
  const [theme] = await db.select({ id: monthlyThemes.id }).from(monthlyThemes).where(and(eq(monthlyThemes.id, themeId), eq(monthlyThemes.userId, userId)));
  if (!theme) throw new UserError("That theme no longer exists.");
  await db.insert(themeAssignments).values({ userId, month, themeId })
    .onConflictDoUpdate({ target: [themeAssignments.userId, themeAssignments.month], set: { themeId } });
}
