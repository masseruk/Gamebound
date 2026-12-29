import { z } from "zod";
import { STATUS_KEYS, STOREFRONT_KEYS } from "@/lib/labels";

const many = z.preprocess((v) => (v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v]), z.array(z.string().max(200)).max(100));
const manyOf = <T extends readonly [string, ...string[]]>(values: T) => z.preprocess((v) => (v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v]), z.array(z.enum(values)));
const num = z.preprocess((v) => (v === undefined || v === "" || v === null ? undefined : Number(v)), z.number().finite().optional());

export const SORTS = { title: "Title", added: "Recently added", released: "Release date", playtime: "Most played", length: "Shortest first", rating: "Highest rated", lastPlayed: "Last played" } as const;

/** Read straight from the query string, so a filtered library can be bookmarked and shared between devices. */
export const libraryFiltersSchema = z.object({
  q: z.string().trim().max(200).catch("").default(""),
  platform: many, store: manyOf(STOREFRONT_KEYS).catch([]), genre: many, developer: many, publisher: many, tag: many, collection: many,
  status: manyOf(STATUS_KEYS).catch([]),
  played: z.enum(["played", "unplayed", "unknown"]).optional().catch(undefined),
  decade: num.catch(undefined), yearFrom: num.catch(undefined), yearTo: num.catch(undefined),
  lengthMin: num.catch(undefined), lengthMax: num.catch(undefined), hoursMin: num.catch(undefined), hoursMax: num.catch(undefined), ratingMin: num.catch(undefined),
  eligible: z.enum(["yes", "no"]).optional().catch(undefined),
  gotm: z.enum(["yes", "no"]).optional().catch(undefined),
  single: z.enum(["yes"]).optional().catch(undefined),
  owned: z.enum(["owned", "removed", "any"]).catch("owned").default("owned"),
  kind: z.enum(["game", "extras", "any"]).catch("game").default("game"),
  sort: z.enum(Object.keys(SORTS) as [keyof typeof SORTS, ...(keyof typeof SORTS)[]]).catch("title").default("title"),
  view: z.enum(["grid", "list"]).optional().catch(undefined),
  size: z.enum(["s", "m", "l"]).optional().catch(undefined),
  page: z.preprocess((v) => Math.max(1, Math.floor(Number(v) || 1)), z.number()),
});
export type LibraryFilters = z.infer<typeof libraryFiltersSchema>;

const DEFAULTS: Record<string, unknown> = { owned: "owned", kind: "game", sort: "title", page: 1 };
export function toQuery(filters: Partial<LibraryFilters>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v === undefined || v === null || v === "" || DEFAULTS[k] === v) continue;
    if (Array.isArray(v)) v.forEach((x) => p.append(k, String(x)));
    else p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}
export const activeFilterCount = (f: LibraryFilters) =>
  Object.entries(f).filter(([k, v]) => !["q", "sort", "view", "size", "page"].includes(k) && v !== undefined && DEFAULTS[k] !== v && !(Array.isArray(v) && !v.length)).length;
