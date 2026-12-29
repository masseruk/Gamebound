import type { ReactNode } from "react";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { achievements, games, type Achievement, type Screenshot } from "@/db/schema";
import { docRefs, isSafeLink, type RichDoc, type RichNode } from "@/modules/journal/doc";
import { shotsByIds } from "@/modules/screenshots/service";
import { AchievementCard } from "./achievement-card";
import { Lightbox } from "./lightbox";
import { shotUrl } from "./game";
import { cx } from "./ui";

type Refs = { shots: Map<string, Screenshot>; unlocks: Map<string, Achievement & { gameTitle: string }> };
export async function loadRefs(userId: string, docs: (RichDoc | null)[]): Promise<Refs> {
  const all = docs.map(docRefs), a = [...new Set(all.flatMap((r) => r.achievements))];
  const [shots, unlocks, titles] = await Promise.all([shotsByIds(userId, [...new Set(all.flatMap((r) => r.screenshots))]), a.length ? db.select().from(achievements).where(inArray(achievements.id, a)) : [], a.length ? db.select({ id: games.id, title: games.title }).from(games).innerJoin(achievements, inArray(achievements.id, a)).groupBy(games.id) : []]);
  const title = new Map(titles.map((t) => [t.id, t.title]));
  return { shots: new Map(shots.map((s) => [s.id, s])), unlocks: new Map(unlocks.filter((u) => u.userId === userId).map((u) => [u.id, { ...u, gameTitle: title.get(u.gameId) ?? "" }])) };
}
const shot = (s: Screenshot, caption: string) => ({ id: s.id, width: s.width, height: s.height, caption: caption || s.caption || "", name: s.originalFilename });

/** Turns stored JSON into elements. Nothing is ever inserted as HTML. */
export function RichDocView({ doc, refs, className }: { doc: RichDoc | null; refs: Refs; className?: string }) {
  const kids = (n: RichNode) => n.content?.map((c, i) => <Node key={i} n={c} />);
  function Node({ n }: { n: RichNode }): ReactNode {
    switch (n.type) {
      case "text": return (n.marks ?? []).reduce<ReactNode>((t, m) => m.type === "bold" ? <strong>{t}</strong> : m.type === "italic" ? <em>{t}</em> : m.type === "strike" ? <s>{t}</s> : m.type === "underline" ? <u>{t}</u> : m.type === "code" ? <code>{t}</code>
        : m.type === "link" && isSafeLink(m.attrs?.href) ? <a href={m.attrs.href as string} rel="noopener noreferrer nofollow" target="_blank">{t}</a> : t, n.text);
      case "paragraph": return <p>{kids(n) ?? <br />}</p>;
      case "heading": { const H = (["h2", "h3", "h4"] as const)[Number(n.attrs?.level ?? 2) - 2] ?? "h2"; return <H>{kids(n)}</H>; }
      case "bulletList": return <ul>{kids(n)}</ul>;
      case "orderedList": return <ol start={Number(n.attrs?.start) || 1}>{kids(n)}</ol>;
      case "listItem": return <li>{kids(n)}</li>;
      case "blockquote": return <blockquote>{kids(n)}</blockquote>;
      case "codeBlock": return <pre><code>{kids(n)}</code></pre>;
      case "horizontalRule": return <hr />;
      case "hardBreak": return <br />;
      case "spoiler": return <details className="rounded-md border border-line bg-surface px-4 py-3"><summary className="font-sans text-base font-semibold">{String(n.attrs?.label || "Spoiler")}</summary><div className="mt-3 space-y-4">{kids(n)}</div></details>;
      case "screenshot": { const s = refs.shots.get(String(n.attrs?.id)); return s ? <Lightbox shots={[shot(s, String(n.attrs?.caption ?? ""))]} full={n.attrs?.size === "full"} /> : <p className="hint font-sans">A screenshot here is no longer available.</p>; }
      case "gallery": { const list = ((n.attrs?.ids as string[]) ?? []).flatMap((id) => refs.shots.get(id) ?? []); return list.length ? <figure className="lg:-mr-24"><Lightbox shots={list.map((s) => shot(s, ""))} />{n.attrs?.caption ? <figcaption className="hint mt-2 font-sans">{String(n.attrs.caption)}</figcaption> : null}</figure> : null; }
      case "achievement": { const a = refs.unlocks.get(String(n.attrs?.id)); return a ? <AchievementCard a={a} /> : null; }
      default: return kids(n);
    }
  }
  return <div className={cx("prose-book", className)}>{doc?.content?.map((n, i) => <Node key={i} n={n} />)}</div>;
}
export const shotThumb = (id: string, w = 480) => shotUrl(id, w);
