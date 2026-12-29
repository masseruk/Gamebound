"use client";
import { ImagePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { cx } from "./ui";

export type Uploaded = { id: string; width: number; height: number; duplicate: boolean };
const IMAGE = /^image\/(png|jpe?g|webp|avif|gif|bmp|tiff|heic|heif)$/i;
export const isImage = (f: File) => IMAGE.test(f.type) || /\.(png|jpe?g|webp|avif)$/i.test(f.name);

export async function uploadShot(file: File, gameId: string | null): Promise<Uploaded> {
  const q = new URLSearchParams({ name: file.name || "pasted.png", modified: String(file.lastModified || "") });
  if (gameId) q.set("game", gameId);
  let r: Response;
  try { r = await fetch(`/api/upload?${q}`, { method: "POST", body: file, headers: { "content-type": "application/octet-stream" } }); } catch { throw new Error("The connection dropped. Try again."); }
  const data = await r.json().catch(() => ({ error: r.status === 413 ? "That file is too large for the server." : "The server gave no answer." }));
  if (!r.ok) throw new Error(data.error);
  return data;
}
/** Sends files one at a time, so a poor connection loses one picture at most. */
export async function uploadAll(files: File[], gameId: string | null, onStep: (done: number, total: number) => void) {
  const ok: Uploaded[] = [], failed: { name: string; reason: string; file: File }[] = [];
  for (const [i, file] of files.entries()) {
    onStep(i, files.length);
    try { ok.push(await uploadShot(file, gameId)); } catch (e) { failed.push({ name: file.name, reason: (e as Error).message, file }); }
  }
  onStep(files.length, files.length);
  return { ok, failed };
}

export function UploadButton({ gameId = null, label = "Add screenshots", tone = "plain", small, className }: { gameId?: string | null; label?: string; tone?: "primary" | "plain" | "quiet"; small?: boolean; className?: string }) {
  const input = useRef<HTMLInputElement>(null), router = useRouter(), [busy, setBusy] = useState(""), [note, setNote] = useState(""), [failed, setFailed] = useState<{ name: string; reason: string; file: File }[]>([]);
  const go = async (files: File[]) => {
    if (!files.length) return;
    setNote(""); setFailed([]);
    const r = await uploadAll(files, gameId, (d, t) => setBusy(`${Math.min(d + 1, t)} of ${t}`));
    const dup = r.ok.filter((x) => x.duplicate).length, added = r.ok.length - dup;
    setBusy(""); setFailed(r.failed);
    setNote([added ? `${added} added.` : "", dup ? `${dup} already here.` : ""].filter(Boolean).join(" "));
    router.refresh();
  };
  return <span className={cx("inline-flex flex-wrap items-center gap-2", className)}>
    <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { go([...(e.target.files ?? [])]); e.target.value = ""; }} />
    <button type="button" disabled={!!busy} onClick={() => input.current?.click()} className={cx("btn", `btn-${tone}`, small && "btn-sm")}><ImagePlus size={18} aria-hidden />{busy ? `Adding ${busy}` : label}</button>
    {note && <span role="status" className="text-sm text-good">{note}</span>}
    {failed.length > 0 && <span role="alert" className="text-sm text-danger">{failed.length === 1 ? `${failed[0].name}: ${failed[0].reason}` : `${failed.length} could not be added. ${failed[0].reason}`} <button type="button" className="link" onClick={() => go(failed.map((f) => f.file))}>Try again</button></span>}
  </span>;
}
