/** The editor's document format. Stored as JSON and rendered by components/rich-doc.tsx, never as HTML. */
export type RichMark = { type: string; attrs?: Record<string, unknown> };
export type RichNode = { type: string; attrs?: Record<string, unknown>; content?: RichNode[]; marks?: RichMark[]; text?: string };
export type RichDoc = { type: "doc"; content?: RichNode[] };

const NODES = new Set(["doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem", "blockquote", "horizontalRule", "hardBreak", "codeBlock", "screenshot", "gallery", "spoiler", "achievement"]);
const MARKS = new Set(["bold", "italic", "strike", "code", "link", "underline"]);
const ID = /^[0-9a-f-]{36}$/i;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export const isSafeLink = (href: unknown): href is string => typeof href === "string" && /^(https?:\/\/|mailto:|\/(?!\/))/i.test(href);

function cleanAttrs(node: RichNode): Record<string, unknown> | undefined {
  const a = node.attrs ?? {};
  switch (node.type) {
    case "heading": return { level: Math.min(4, Math.max(2, Number(a.level) || 2)) };
    case "orderedList": return { start: Math.max(1, Number(a.start) || 1) };
    case "screenshot": return ID.test(str(a.id, 36)) ? { id: a.id, caption: str(a.caption, 500), size: a.size === "full" ? "full" : "text" } : undefined;
    case "gallery": return { ids: (Array.isArray(a.ids) ? a.ids : []).filter((x) => ID.test(str(x, 36))).slice(0, 60), caption: str(a.caption, 500) };
    case "spoiler": return { label: str(a.label, 120) };
    case "achievement": return ID.test(str(a.id, 36)) ? { id: a.id } : undefined;
    default: return undefined;
  }
}

/** Drops anything the renderer does not know. Input comes from the browser, so nothing in it is trusted. */
export function sanitizeDoc(input: unknown): RichDoc {
  let budget = 50_000;
  const visit = (raw: unknown, depth: number): RichNode | null => {
    if (!raw || typeof raw !== "object" || depth > 30 || budget-- <= 0) return null;
    const node = raw as RichNode;
    if (!NODES.has(node.type)) return null;
    if (node.type === "text") {
      if (typeof node.text !== "string" || !node.text) return null;
      const marks = (Array.isArray(node.marks) ? node.marks : [])
        .filter((m) => MARKS.has(m?.type) && (m.type !== "link" || isSafeLink(m.attrs?.href)))
        .map((m) => (m.type === "link" ? { type: "link", attrs: { href: str(m.attrs!.href, 2000) } } : { type: m.type }));
      return { type: "text", text: node.text.slice(0, 200_000), ...(marks.length ? { marks } : {}) };
    }
    const attrs = cleanAttrs(node);
    if ((node.type === "screenshot" || node.type === "achievement") && !attrs) return null;
    const content = Array.isArray(node.content) ? node.content.map((c) => visit(c, depth + 1)).filter((c): c is RichNode => !!c) : undefined;
    return { type: node.type, ...(attrs ? { attrs } : {}), ...(content?.length ? { content } : {}) };
  };
  const root = visit(input, 0);
  return root?.type === "doc" ? (root as RichDoc) : { type: "doc", content: [] };
}

const BLOCKS = new Set(["paragraph", "heading", "listItem", "blockquote", "codeBlock", "spoiler", "screenshot", "gallery"]);
export function docText(doc: RichDoc | null | undefined, options: { spoilers?: boolean } = {}): string {
  let out = "";
  const walk = (node: RichNode) => {
    if (node.type === "spoiler" && options.spoilers === false) return;
    if (node.type === "text") out += node.text ?? "";
    if (node.type === "hardBreak") out += "\n";
    if (node.type === "screenshot" || node.type === "gallery") out += str(node.attrs?.caption, 500);
    node.content?.forEach(walk);
    if (BLOCKS.has(node.type)) out += "\n";
  };
  if (doc) walk(doc as RichNode);
  return out.replace(/\n{2,}/g, "\n").trim();
}
export const countWords = (text: string) => text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;

export function docRefs(doc: RichDoc | null | undefined): { screenshots: string[]; achievements: string[] } {
  const screenshots: string[] = [], achievements: string[] = [];
  const walk = (node: RichNode) => {
    if (node.type === "screenshot") screenshots.push(String(node.attrs?.id));
    if (node.type === "gallery") screenshots.push(...((node.attrs?.ids as string[]) ?? []));
    if (node.type === "achievement") achievements.push(String(node.attrs?.id));
    node.content?.forEach(walk);
  };
  if (doc) walk(doc as RichNode);
  return { screenshots: [...new Set(screenshots)], achievements: [...new Set(achievements)] };
}
export const isEmptyDoc = (doc: RichDoc) => !docText(doc) && !docRefs(doc).screenshots.length && !docRefs(doc).achievements.length;
export const textDoc = (text: string): RichDoc => ({
  type: "doc", content: text.split(/\n{2,}/).filter(Boolean).map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })),
});
