import Link from "next/link";
import { plural } from "@/lib/format";
import type { Memory } from "@/modules/memories/service";
import { shotUrl } from "./game";

const ago = (n: number) => (n === 1 ? "One year ago" : `${["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][n] ?? n} years ago`);
export function memoryText(m: Memory) {
  const g = m.gameTitle ?? "a game";
  switch (m.kind) {
    case "completion": return `You finished ${g}.`;
    case "entry": return m.title ? `You wrote "${m.title}"${m.gameTitle ? ` about ${g}` : ""}.` : `You wrote about ${g}.`;
    case "selection": return `You chose ${g} as your Game of the Month.`;
    case "review": return `You reviewed ${g}${m.rating !== null ? `, and gave it ${m.rating}/10` : ""}.`;
    case "screenshots": return `You took ${plural(m.count, "screenshot")}${m.gameTitle ? ` in ${g}` : ""}.`;
    case "achievements": return `You unlocked ${plural(m.count, "achievement")} in ${g}.`;
  }
}
const hrefOf = (m: Memory) => (m.kind === "entry" ? `/journal/${m.ids[0]}` : m.kind === "selection" ? `/month/${m.ids[0]}` : m.gameId ? `/games/${m.gameId}${m.kind === "screenshots" ? "?tab=screenshots" : m.kind === "achievements" ? "?tab=achievements" : ""}` : "/screenshots");

export function MemoryItem({ m, year, compact, day }: { m: Memory; year: number; compact?: boolean; day?: string }) {
  const at = day ? `${m.year}${day.slice(4)}` : null;
  return <div className="border-l-2 border-accent pl-4"><p className="hint">{ago(year - m.year)}</p><p className="mt-0.5"><Link href={hrefOf(m)} className={compact ? "hover:text-accent" : "font-book text-xl font-semibold hover:text-accent"}>{memoryText(m)}</Link></p>
    {m.excerpt && !compact && <p className="mt-2 max-w-[66ch] font-book text-muted">{m.excerpt}{m.excerpt.length >= 280 ? "…" : ""}</p>}
    {m.kind === "achievements" && !compact && <p className="hint mt-1">{m.ids.join(", ")}{m.count > m.ids.length ? " and more" : ""}</p>}
    {m.kind === "screenshots" && <span className="mt-3 flex flex-wrap gap-2">{m.ids.slice(0, compact ? 3 : 6).map((id) =>
      // eslint-disable-next-line @next/next/no-img-element
      <img key={id} src={shotUrl(id, 320)} alt="" loading="lazy" className="h-20 rounded-sm bg-raised object-cover sm:h-24" />)}</span>}
    {!compact && m.gameId && at && <p className="mt-3"><Link href={`/journal/new?game=${m.gameId}&date=${at}`} className="link text-sm">Look back on it in your journal</Link></p>}</div>;
}
