const ROMAN: Record<string, string> = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10", xi: "11", xii: "12", xiii: "13", xiv: "14", xv: "15", xvi: "16" };

/** For comparing titles: "The Witcher® III – Wild Hunt" and "witcher 3: wild hunt" come out the same. */
export function normalizeTitle(title: string): string {
  // The signs go first: NFKD would turn ™ into the letters "TM".
  return title.replace(/[™®©℠]/g, "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\((?:tm|r|c)\)/g, "").replace(/&/g, " and ").replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").map((w, i) => (i > 0 && ROMAN[w]) || w).join(" ").replace(/^(the|a|an) /, "");
}
export const sortTitle = (title: string) => title.trim().replace(/^(the|a|an)\s+/i, "").toLowerCase();

const EDITION = /\b(remake|remaster(?:ed)?|reloaded|redux|definitive|enhanced|anniversary|goty|game of the year|complete|ultimate|deluxe|gold|directors cut|hd|classic|collection|trilogy|special|legendary|royal|reboot|reimagined|final cut|vr|demo|edition)\b/g;
/** Words that make two similar titles different games, or at least different versions. */
export const editionWords = (normalized: string) => [...new Set(normalized.match(EDITION) ?? [])].filter((w) => w !== "edition").sort();
export const withoutEdition = (normalized: string) => normalized.replace(EDITION, " ").replace(/\s+/g, " ").trim();
const numbers = (s: string) => (s.match(/\b\d+\b/g) ?? []).join(",");

function trigrams(s: string) {
  const padded = `  ${s} `;
  const set = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) set.add(padded.slice(i, i + 3));
  return set;
}
/** 0–1. Sequels differ only by a number, so differing numbers always score 0. */
export function titleSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (numbers(a) !== numbers(b)) return 0;
  const x = trigrams(a), y = trigrams(b);
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  return shared / (x.size + y.size - shared);
}

const KIND_PATTERNS: [RegExp, "soundtrack" | "demo" | "server" | "test"][] = [
  [/\b(soundtrack|ost|original score)\b/i, "soundtrack"], [/\bdemo\b|\bprologue\b(?=\s*$)/i, "demo"],
  [/\bdedicated server\b/i, "server"], [/\b(playtest|test server|public test|beta test|test client|staging branch|ptr)\b/i, "test"],
];
/** Only used when a provider does not say what the item is. */
export const guessKind = (title: string) => KIND_PATTERNS.find(([re]) => re.test(title))?.[1] ?? "game";
