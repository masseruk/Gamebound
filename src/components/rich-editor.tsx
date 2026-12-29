"use client";
import { mergeAttributes, Node, type Editor } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type NodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { ArrowDown, ArrowUp, Bold, EyeOff, Heading2, Heading3, ImagePlus, Images, Italic, Link2, List, ListOrdered, Quote, Redo2, Strikethrough, Trash2, Undo2 } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AchievementCard } from "./achievement-card";
import { Dialog } from "./dialog";
import { shotUrl } from "./game";
import { Button, Field, Note, cx } from "./ui";
import { isImage, uploadAll } from "./upload";
import type { RichDoc } from "@/modules/journal/doc";

export type CardData = { id: string; name: string; description: string | null; iconUrl: string | null; globalPercent: number | null; gameTitle?: string };
const Cards = createContext<Map<string, CardData>>(new Map());

/** Buttons shown on a selected block. Moving with buttons works by touch and keyboard, where dragging does not. */
function BlockTools({ editor, getPos, node, children }: NodeViewProps & { children?: ReactNode }) {
  const move = (dir: -1 | 1) => {
    const pos = getPos(); if (pos === undefined) return;
    const { state } = editor, $pos = state.doc.resolve(pos), index = $pos.index(), parent = $pos.parent, other = index + dir;
    if (other < 0 || other >= parent.childCount) return;
    const size = parent.child(other).nodeSize, target = dir < 0 ? pos - size : pos + size;
    editor.chain().command(({ tr }) => { tr.delete(pos, pos + node.nodeSize).insert(target, node); return true; }).setNodeSelection(target).focus().scrollIntoView().run();
  };
  const remove = () => { const pos = getPos(); if (pos !== undefined) editor.chain().deleteRange({ from: pos, to: pos + node.nodeSize }).focus().run(); };
  return <div contentEditable={false} className="flex flex-wrap items-center gap-1 pt-2 font-sans text-base leading-normal">{children}<span className="ml-auto flex">{([["Move up", ArrowUp, () => move(-1)], ["Move down", ArrowDown, () => move(1)], ["Take out of the entry", Trash2, remove]] as const).map(([l, I, f]) => <button key={l} type="button" aria-label={l} title={l} onClick={f} className="grid size-10 place-items-center rounded-md text-muted hover:bg-raised hover:text-text"><I size={17} aria-hidden /></button>)}</span></div>;
}
const Caption = ({ node, updateAttributes }: NodeViewProps) => <input aria-label="Caption" placeholder="Caption" maxLength={500} value={node.attrs.caption ?? ""} onChange={(e) => updateAttributes({ caption: e.target.value })} className="field !min-h-10 min-w-40 flex-1 !py-1" />;

const block = { group: "block", atom: true, draggable: true, selectable: true };
const Screenshot = Node.create({
  name: "screenshot", ...block, addAttributes: () => ({ id: { default: null }, caption: { default: "" }, size: { default: "text" } }), parseHTML: () => [{ tag: "figure[data-shot]" }], renderHTML: ({ HTMLAttributes }) => ["figure", mergeAttributes({ "data-shot": HTMLAttributes.id })],
  addNodeView: () => ReactNodeViewRenderer(function View(p: NodeViewProps) {
    const { node, updateAttributes } = p;
    // eslint-disable-next-line @next/next/no-img-element
    return <NodeViewWrapper as="figure"><img data-drag-handle src={shotUrl(node.attrs.id, 960)} alt={node.attrs.caption} className="max-h-[70vh] w-full cursor-grab rounded-md bg-raised object-contain" /><BlockTools {...p}><Caption {...p} /><Button small tone="quiet" aria-pressed={node.attrs.size === "full"} onClick={() => updateAttributes({ size: node.attrs.size === "full" ? "text" : "full" })}>{node.attrs.size === "full" ? "Wide" : "Text width"}</Button></BlockTools></NodeViewWrapper>;
  }),
});
const Gallery = Node.create({
  name: "gallery", ...block, addAttributes: () => ({ ids: { default: [] }, caption: { default: "" } }), parseHTML: () => [{ tag: "figure[data-gallery]" }], renderHTML: () => ["figure", { "data-gallery": "" }],
  addNodeView: () => ReactNodeViewRenderer(function View(p: NodeViewProps) {
    const ids = p.node.attrs.ids as string[];
    const drop = (id: string) => (ids.length > 1 ? p.updateAttributes({ ids: ids.filter((x) => x !== id) }) : p.deleteNode());
    return <NodeViewWrapper as="figure"><div data-drag-handle className="grid cursor-grab grid-cols-2 gap-2 sm:grid-cols-3">{ids.map((id) => <span key={id} className="group relative">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shotUrl(id, 480)} alt="" className="aspect-video w-full rounded-md bg-raised object-cover" /><button type="button" contentEditable={false} aria-label="Take this picture out" onClick={() => drop(id)} className="absolute top-1 right-1 grid size-9 place-items-center rounded-md bg-ground/85"><Trash2 size={15} aria-hidden /></button></span>)}</div><BlockTools {...p}><Caption {...p} /></BlockTools></NodeViewWrapper>;
  }),
});
const Achievement = Node.create({
  name: "achievement", ...block, addAttributes: () => ({ id: { default: null } }), parseHTML: () => [{ tag: "div[data-achievement]" }], renderHTML: () => ["div", { "data-achievement": "" }],
  addNodeView: () => ReactNodeViewRenderer(function View(p: NodeViewProps) {
    const a = useContext(Cards).get(p.node.attrs.id);
    return <NodeViewWrapper><div data-drag-handle className="cursor-grab">{a ? <AchievementCard a={a} /> : <p className="hint font-sans">Achievement</p>}</div><BlockTools {...p} /></NodeViewWrapper>;
  }),
});
const Spoiler = Node.create({
  name: "spoiler", group: "block", content: "block+", defining: true, addAttributes: () => ({ label: { default: "" } }), parseHTML: () => [{ tag: "details" }], renderHTML: () => ["details", 0],
  addNodeView: () => ReactNodeViewRenderer(function View(p: NodeViewProps) {
    return <NodeViewWrapper className="rounded-md border border-dashed border-edge px-4 pt-3 pb-4"><div contentEditable={false} className="mb-3 flex items-center gap-2 font-sans text-base"><EyeOff size={17} aria-hidden className="text-muted" /><input aria-label="What the reader sees before opening it" placeholder="Spoiler" maxLength={120} value={p.node.attrs.label} onChange={(e) => p.updateAttributes({ label: e.target.value })} className="field !min-h-10 !py-1" /></div><NodeViewContent className="space-y-4" /><BlockTools {...p} /></NodeViewWrapper>;
  }),
});

export type EditorHandle = { addShots: (ids: string[]) => void; addAchievements: (cards: CardData[]) => void };
type Props = { initial: RichDoc | null; onChange: (doc: RichDoc) => void; gameId: string | null; cards?: CardData[]; placeholder: string; label: string; handle?: (h: EditorHandle | null) => void; tools?: ReactNode; short?: boolean };

export function RichEditor({ initial, onChange, gameId, cards = [], placeholder, label, handle, tools, short }: Props) {
  const [known, setKnown] = useState(() => new Map(cards.map((c) => [c.id, c]))), [busy, setBusy] = useState(""), [failed, setFailed] = useState<{ name: string; reason: string; file: File }[]>([]), [picker, setPicker] = useState(false), game = useRef(gameId), change = useRef(onChange), files = useRef<HTMLInputElement>(null);
  useEffect(() => { game.current = gameId; change.current = onChange; });
  const upload = useRef<(l: File[], pos?: number) => void>(() => undefined), place = useRef<(content: object[]) => void>(() => undefined);
  const editor = useEditor({
    immediatelyRender: false, shouldRerenderOnTransaction: false,
    extensions: [StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false, autolink: true, defaultProtocol: "https", HTMLAttributes: { rel: "noopener noreferrer nofollow" } }, dropcursor: { color: "var(--accent)", width: 3 } }), Placeholder.configure({ placeholder }), Screenshot, Gallery, Spoiler, Achievement],
    content: initial?.content?.length ? initial : undefined,
    editorProps: {
      attributes: { class: cx("prose-book", short && "!min-h-40"), role: "textbox", "aria-multiline": "true", "aria-label": label },
      handlePaste: (_v, e) => { const l = [...(e.clipboardData?.files ?? [])].filter(isImage); if (!l.length) return false; e.preventDefault(); upload.current(l); return true; },
      handleDrop: (v, e, _s, moved) => { const l = [...(e.dataTransfer?.files ?? [])].filter(isImage); if (moved || !l.length) return false; e.preventDefault(); upload.current(l, v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos); return true; },
    },
    // Copied, because the editor's attribute objects have no prototype and React refuses to send those to the server.
    onUpdate: ({ editor: ed }) => change.current(JSON.parse(JSON.stringify(ed.getJSON())) as RichDoc),
  });
  useEffect(() => {
    if (!editor) return;
    const nodes = (ids: string[]) => (ids.length > 2 ? [{ type: "gallery", attrs: { ids, caption: "" } }] : ids.map((id) => ({ type: "screenshot", attrs: { id, caption: "", size: "text" } })));
    /** Pictures go between paragraphs, after the block the cursor is in, and writing carries on below them. */
    const insert = (content: object[], at?: number) => {
      const $pos = editor.state.doc.resolve(Math.min(at ?? editor.state.selection.to, editor.state.doc.content.size)), top = $pos.depth ? $pos.after(1) : $pos.pos, empty = $pos.depth === 1 && $pos.parent.type.name === "paragraph" && !$pos.parent.content.size;
      const from = empty ? $pos.before(1) : top;
      editor.chain().focus().insertContentAt(empty ? { from, to: top } : from, [...content, ...(top >= editor.state.doc.content.size ? [{ type: "paragraph" }] : [])]).scrollIntoView().run();
    };
    place.current = (content) => insert(content);
    upload.current = async (list, at) => {
      let pos = at ?? editor.state.selection.to;
      const track = ({ transaction }: { transaction: { mapping: { map: (n: number) => number } } }) => { pos = transaction.mapping.map(pos); };
      editor.on("transaction", track); setFailed([]);
      const r = await uploadAll(list, game.current, (d, t) => setBusy(d < t ? `Adding picture ${d + 1} of ${t}` : ""));
      editor.off("transaction", track); setFailed(r.failed);
      if (r.ok.length && !editor.isDestroyed) insert(nodes(r.ok.map((x) => x.id)), pos);
    };
    handle?.({ addShots: (ids) => insert(nodes(ids)), addAchievements: (list) => { setKnown((m) => new Map([...m, ...list.map((c) => [c.id, c] as const)])); insert(list.map((c) => ({ type: "achievement", attrs: { id: c.id } }))); } });
    return () => handle?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handle is a setter supplied once
  }, [editor]);
  return <Cards.Provider value={known}>
    <div className="sticky top-0 z-10 -mx-2 border-b bg-ground px-1 py-1">{editor && <Toolbar editor={editor} onFiles={() => files.current?.click()} onLibrary={() => setPicker(true)} extra={tools} />}
      {busy && <p role="status" className="hint px-2 pb-1">{busy}. You can keep writing.</p>}{failed.length > 0 && <Note tone="error" className="m-2">{failed.map((f) => `${f.name}: ${f.reason}`).slice(0, 2).join(" ")} <button type="button" className="link" onClick={() => upload.current(failed.map((f) => f.file))}>Try again</button></Note>}</div>
    <input ref={files} type="file" accept="image/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; if (l.length) upload.current(l); e.target.value = ""; }} />
    <EditorContent editor={editor} className="pt-6" />
    {editor && <LibraryPicker open={picker} onClose={() => setPicker(false)} gameId={gameId} onPick={(ids, together) => { setPicker(false); place.current(together ? [{ type: "gallery", attrs: { ids, caption: "" } }] : ids.map((id) => ({ type: "screenshot", attrs: { id, caption: "", size: "text" } }))); }} />}
  </Cards.Provider>;
}

const B = ({ label, on, off, act, children }: { label: string; on?: boolean; off?: boolean; act: () => void; children: ReactNode }) => <button type="button" aria-label={label} title={label} aria-pressed={on} disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={act} className={cx("grid size-10 shrink-0 place-items-center rounded-md disabled:opacity-35", on ? "bg-raised text-accent" : "text-muted hover:bg-raised hover:text-text")}>{children}</button>;
function Toolbar({ editor, onFiles, onLibrary, extra }: { editor: Editor; onFiles: () => void; onLibrary: () => void; extra?: ReactNode }) {
  const [link, setLink] = useState<string | null>(null);
  const s = useEditorState({ editor, selector: ({ editor: e }) => ({ bold: e.isActive("bold"), italic: e.isActive("italic"), strike: e.isActive("strike"), h2: e.isActive("heading", { level: 2 }), h3: e.isActive("heading", { level: 3 }), ul: e.isActive("bulletList"), ol: e.isActive("orderedList"), quote: e.isActive("blockquote"), spoiler: e.isActive("spoiler"), link: e.isActive("link"), undo: e.can().undo(), redo: e.can().redo() }) });
  const c = () => editor.chain().focus();
  const wrap = () => (s.spoiler ? c().lift("spoiler").run() : c().wrapIn("spoiler").run());
  return <div role="toolbar" aria-label="Formatting" className="flex items-center gap-0.5 overflow-x-auto">
    <B label="Heading" on={s.h2} act={() => c().toggleHeading({ level: 2 }).run()}><Heading2 size={19} aria-hidden /></B><B label="Smaller heading" on={s.h3} act={() => c().toggleHeading({ level: 3 }).run()}><Heading3 size={19} aria-hidden /></B><B label="Bold" on={s.bold} act={() => c().toggleBold().run()}><Bold size={18} aria-hidden /></B><B label="Italic" on={s.italic} act={() => c().toggleItalic().run()}><Italic size={18} aria-hidden /></B><B label="Strikethrough" on={s.strike} act={() => c().toggleStrike().run()}><Strikethrough size={18} aria-hidden /></B>
    <B label="Bulleted list" on={s.ul} act={() => c().toggleBulletList().run()}><List size={19} aria-hidden /></B><B label="Numbered list" on={s.ol} act={() => c().toggleOrderedList().run()}><ListOrdered size={19} aria-hidden /></B><B label="Quote" on={s.quote} act={() => c().toggleBlockquote().run()}><Quote size={18} aria-hidden /></B><B label="Link" on={s.link} act={() => setLink(editor.getAttributes("link").href ?? "")}><Link2 size={19} aria-hidden /></B><B label="Spoiler section" on={s.spoiler} act={wrap}><EyeOff size={18} aria-hidden /></B>
    <B label="Add pictures from this device" act={onFiles}><ImagePlus size={19} aria-hidden /></B><B label="Add from your screenshots" act={onLibrary}><Images size={19} aria-hidden /></B><B label="Undo" off={!s.undo} act={() => c().undo().run()}><Undo2 size={18} aria-hidden /></B><B label="Redo" off={!s.redo} act={() => c().redo().run()}><Redo2 size={18} aria-hidden /></B><span className="ml-auto flex shrink-0">{extra}</span>
    <Dialog open={link !== null} onClose={() => setLink(null)} title="Link"><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); let href = String(new FormData(e.currentTarget).get("href")).trim(); if (href && !/^(https?:|mailto:|\/)/i.test(href)) href = `https://${href}`; if (!href) c().extendMarkRange("link").unsetLink().run(); else if (editor.state.selection.empty && !s.link) c().insertContent([{ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }, { type: "text", text: " " }]).run(); else c().extendMarkRange("link").setLink({ href }).run(); setLink(null); }}><Field label="Address"><input name="href" className="field" defaultValue={link ?? ""} autoFocus placeholder="https://" /></Field><div className="flex gap-2"><Button type="submit" tone="primary">Save link</Button>{s.link && <Button tone="quiet" onClick={() => { c().extendMarkRange("link").unsetLink().run(); setLink(null); }}>Remove link</Button>}</div></form></Dialog></div>;
}

type LibShot = { id: string; width: number; height: number; caption: string | null; name: string; gameTitle: string | null };
function LibraryPicker({ open, onClose, gameId, onPick }: { open: boolean; onClose: () => void; gameId: string | null; onPick: (ids: string[], together: boolean) => void }) {
  const [all, setAll] = useState(false), [rows, setRows] = useState<LibShot[] | null>(null), [more, setMore] = useState(false), [picked, setPicked] = useState<string[]>([]), [failed, setFailed] = useState(false);
  const load = async (offset: number, signal?: AbortSignal) => { try { const r = await fetch(`/api/shots?offset=${offset}${gameId && !all ? `&game=${gameId}` : ""}`, { signal }); if (!r.ok) throw new Error(); const d: LibShot[] = await r.json(); setRows((o) => (offset ? [...(o ?? []), ...d] : d)); setMore(d.length === 48); setFailed(false); } catch { if (!signal?.aborted) setFailed(true); } };
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect -- reload when what is being asked for changes
  useEffect(() => { if (!open) return; const c = new AbortController(); setPicked([]); setRows(null); load(0, c.signal); return () => c.abort(); }, [open, all, gameId]);
  const flip = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return <Dialog open={open} onClose={onClose} title="Your screenshots" wide>{gameId && <div className="mb-4 flex gap-2"><Button small tone={all ? "plain" : "primary"} aria-pressed={!all} onClick={() => setAll(false)}>This game</Button><Button small tone={all ? "primary" : "plain"} aria-pressed={all} onClick={() => setAll(true)}>All games</Button></div>}
    {failed && <Note tone="error">Your screenshots could not be loaded.</Note>}{rows && !rows.length && <p className="py-8 text-center text-muted">None yet.</p>}
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">{rows?.map((s) => { const n = picked.indexOf(s.id); return <li key={s.id}><button type="button" aria-pressed={n >= 0} aria-label={s.caption || s.name} onClick={() => flip(s.id)} className={cx("relative block w-full overflow-hidden rounded-md", n >= 0 && "outline-3 outline-accent")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shotUrl(s.id, 320)} alt="" loading="lazy" className="aspect-video w-full bg-raised object-cover" />{n >= 0 && <span className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-ink">{n + 1}</span>}</button></li>; })}</ul>
    {more && <div className="mt-4 text-center"><Button small onClick={() => load(rows!.length)}>Show more</Button></div>}
    <div className="sticky -bottom-5 -mx-5 mt-4 flex flex-wrap gap-2 border-t bg-surface px-5 py-4 sm:-bottom-6 sm:-mx-6 sm:px-6"><Button tone="primary" disabled={!picked.length} onClick={() => onPick(picked, false)}>Add {picked.length || ""}</Button>{picked.length > 1 && <Button onClick={() => onPick(picked, true)}>Add as a gallery</Button>}<Button tone="quiet" onClick={onClose}>Cancel</Button></div></Dialog>;
}
