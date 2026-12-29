"use server";
import { z } from "zod";
import { run, uuid } from "@/lib/action";
import { ABANDON_REASONS } from "@/lib/labels";
import { abandon, generateShortlist, reroll, selectGame, setThemeDisabled, stopMonth } from "@/modules/challenge/service";
import { assignTheme, deleteTheme, saveTheme } from "@/modules/challenge/themes";
import { selectionFiltersSchema } from "@/modules/challenge/types";
import { eligibleCount } from "@/modules/challenge/eligibility";
import { savePreset } from "@/modules/library/service";

const reason = z.enum(Object.keys(ABANDON_REASONS) as [keyof typeof ABANDON_REASONS]).nullable();
const note = z.string().trim().max(2000).nullish().transform((v) => v || null);
const name = z.string().trim().min(1, "Give it a name.").max(80);

export const drawShortlist = async (input: unknown) => run(selectionFiltersSchema, input, async (u, f) => { await generateShortlist(u.id, f); });
export const rerollShortlist = async (input: unknown) => run(z.object({ confirmedBarelyPlayed: z.boolean().optional(), filters: selectionFiltersSchema.optional() }), input, async (u, d) => { await reroll(u.id, d); });
export const chooseGame = async (input: unknown) => run(uuid, input, async (u, id) => { await selectGame(u.id, id); });
export const abandonGame = async (input: unknown) => run(z.object({ attemptId: uuid, reason, note }), input, async (u, d) => { await abandon(u.id, d); });
export const closeMonth = async (input: unknown) => run(z.object({ reason, note }), input, async (u, d) => { await stopMonth(u.id, d); });
export const toggleTheme = async (input: unknown) => run(z.boolean(), input, async (u, off) => { await setThemeDisabled(u.id, off); });
export const saveSelectionPreset = async (input: unknown) => run(z.object({ name, filters: selectionFiltersSchema }), input, (u, d) => savePreset(u.id, "selection", d.name, d.filters));

export const editTheme = async (input: unknown) => run(z.object({ id: uuid.optional(), name, description: note, filters: selectionFiltersSchema, repeatMonth: z.number().int().min(1).max(12).nullable(), enabled: z.boolean() }), input, async (u, d) => { await saveTheme(u.id, d); });
export const removeTheme = async (input: unknown) => run(uuid, input, async (u, id) => { await deleteTheme(u.id, id); });
export const planTheme = async (input: unknown) => run(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/), themeId: uuid.nullable() }), input, (u, d) => assignTheme(u.id, d.month, d.themeId));
export const countTheme = async (input: unknown) => run(selectionFiltersSchema, input, (u, f) => eligibleCount({ userId: u.id, settings: u.settings, filters: [f] }), { refresh: false });
