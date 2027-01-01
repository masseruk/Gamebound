"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { gameOwnership, games, GAME_KINDS, GAME_STATUSES } from "@/db/schema";
import { run, uuid } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { dismissSuggestion, mergeGames, separateOwnership } from "@/modules/library/duplicates";
import { libraryFiltersSchema } from "@/modules/library/filters";
import { addManualGame, addManualOwnership, addTags, deleteCollection, deletePreset, removeManualOwnership, saveCollection, savePreset, setExcluded, setGameTags, setInCollection } from "@/modules/library/service";
import { linkIgdb, searchIgdb } from "@/modules/integrations/service";
import { addGenres, deleteGenre, saveGenre } from "@/modules/metadata/genres";
import { setArtFromUrl } from "@/modules/metadata/artwork";
import { setOverrides, unlockFields } from "@/modules/metadata/service";
import { METADATA_FIELDS } from "@/modules/metadata/types";
import { setGameStatus, setPlayHistory } from "@/modules/tracking/service";

const ids = z.array(uuid).min(1, "Select at least one game.").max(2000);
const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).nullish().transform((v) => v || null);
const list = z.array(text(200)).max(50).transform((v) => v.filter(Boolean));
const minutes = z.number().int().min(0).max(600_000).nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a full date.").nullable();

const metadata = z.object({
  title: text(500).min(1, "A title is needed."), kind: z.enum(GAME_KINDS), description: optional(20_000), releaseDate: date, developers: list, publishers: list, genres: list, themes: list, franchises: list, countries: list,
  singlePlayer: z.boolean().nullable(), multiplayer: z.boolean().nullable(), ttbMain: minutes, ttbExtra: minutes, ttbComplete: minutes,
});

export const addGame = async (input: unknown) => run(metadata.partial().required({ title: true }).extend({ platform: text(80).min(1, "Choose a platform."), status: z.enum(GAME_STATUSES), ownGenres: list.optional() }), input,
  (u, { platform, status, ownGenres, ...m }) => addManualGame(u.id, { title: m.title, platform, status, ownGenres, metadata: Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null)) }));
export const editMetadata = async (input: unknown) => run(z.object({ gameId: uuid, changes: metadata.partial() }), input, (u, d) => setOverrides(u.id, d.gameId, d.changes));
export const unlockMetadata = async (input: unknown) => run(z.object({ gameId: uuid, fields: z.array(z.enum(METADATA_FIELDS)).min(1) }), input, (u, d) => unlockFields(u.id, d.gameId, d.fields));
export const artFromUrl = async (input: unknown) => run(z.object({ gameId: uuid, kind: z.enum(["cover", "banner"]), url: z.url("Enter a full web address.") }), input, (u, d) => setArtFromUrl(u.id, d.gameId, d.kind, d.url));

export const setStatus = async (input: unknown) => run(z.object({ ids, status: z.enum(GAME_STATUSES) }), input, (u, d) => setGameStatus(u.id, d.ids, d.status));
export const setHistory = async (input: unknown) => run(z.object({ ids, history: z.enum(["played", "unplayed", "unknown"]) }), input, (u, d) => setPlayHistory(u.id, d.ids, d.history));
export const exclude = async (input: unknown) => run(z.object({ ids, excluded: z.boolean() }), input, (u, d) => setExcluded(u.id, d.ids, d.excluded));
export const tagGames = async (input: unknown) => run(z.object({ ids, tags: list }), input, (u, d) => addTags(u.id, d.ids, d.tags));
export const replaceTags = async (input: unknown) => run(z.object({ gameId: uuid, tags: list }), input, (u, d) => setGameTags(u.id, d.gameId, d.tags));
export const updateGame = async (input: unknown) => run(z.object({ gameId: uuid, notes: optional(20_000).optional(), hideMemories: z.boolean().optional(), preferredOwnershipId: uuid.nullish() }), input, async (u, { gameId, ...d }) => {
  if (d.preferredOwnershipId && !(await db.$count(gameOwnership, and(eq(gameOwnership.id, d.preferredOwnershipId), eq(gameOwnership.gameId, gameId))))) throw new UserError("That copy belongs to another game.");
  await db.update(games).set(d).where(and(eq(games.id, gameId), eq(games.userId, u.id)));
});

export const editGenre = async (input: unknown) => run(z.object({ id: uuid.optional(), name: text(60).min(1, "Give the genre a name.") }), input, (u, d) => saveGenre(u.id, d));
export const removeGenre = async (input: unknown) => run(uuid, input, (u, id) => deleteGenre(u.id, id));
export const addGenresTo = async (input: unknown) => run(z.object({ ids, genres: list }), input, (u, d) => addGenres(u.id, d.ids, d.genres));
export const editCollection = async (input: unknown) => run(z.object({ id: uuid.optional(), name: text(80).min(1, "Give the collection a name."), description: optional(500) }), input, (u, d) => saveCollection(u.id, d));
export const removeCollection = async (input: unknown) => run(uuid, input, async (u, id) => { await deleteCollection(u.id, id); });
export const collect = async (input: unknown) => run(z.object({ collectionId: uuid, ids, member: z.boolean() }), input, (u, d) => setInCollection(u.id, d.collectionId, d.ids, d.member));
export const saveLibraryPreset = async (input: unknown) => run(z.object({ name: text(60).min(1, "Give the preset a name."), filters: libraryFiltersSchema }), input, (u, d) => savePreset(u.id, "library", d.name, { ...d.filters, page: 1 }));
export const removePreset = async (input: unknown) => run(uuid, input, async (u, id) => { await deletePreset(u.id, id); });

export const merge = async (input: unknown) => run(z.object({ keep: uuid, remove: uuid }), input, (u, d) => mergeGames(u.id, d.keep, d.remove));
export const notDuplicates = async (input: unknown) => run(uuid, input, async (u, id) => { await dismissSuggestion(u.id, id); });
export const separate = async (input: unknown) => run(uuid, input, (u, id) => separateOwnership(u.id, id));
export const addCopy = async (input: unknown) => run(z.object({ gameId: uuid, platform: text(80).min(1, "Choose a platform.") }), input, (u, d) => addManualOwnership(u.id, d.gameId, d.platform));
export const removeCopy = async (input: unknown) => run(uuid, input, (u, id) => removeManualOwnership(u.id, id));

export const lookUpMetadata = async (input: unknown) => run(text(200).min(1), input, (u, title) => searchIgdb(u.id, title), { refresh: false });
export const linkMetadata = async (input: unknown) => run(z.object({ gameId: uuid, igdbId: z.number().int() }), input, (u, d) => linkIgdb(u.id, d.gameId, d.igdbId));
