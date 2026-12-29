"use client";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, Note, cx } from "./ui";
import { useAction } from "./use-action";
import type { Result } from "@/lib/action";

export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current; if (open && !d?.open) d?.showModal(); if (!open && d?.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} className={cx("sheet", wide && "!w-[min(56rem,calc(100vw-1.5rem))]")}>
      {open && <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-4"><h2 id={id} className="heading">{title}</h2><button type="button" onClick={onClose} aria-label="Close" className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-text"><X size={20} aria-hidden /></button></div>
        {children}
      </div>}
    </dialog>
  );
}
/** A button that opens a dialog. The body is given a function that closes it. */
export function DialogButton({ label, title, children, wide, ...look }: { label: ReactNode; title: string; children: (close: () => void) => ReactNode; wide?: boolean; tone?: "primary" | "plain" | "quiet" | "danger"; small?: boolean; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return <><Button {...look} onClick={() => setOpen(true)}>{label}</Button><Dialog open={open} onClose={() => setOpen(false)} title={title} wide={wide}>{children(() => setOpen(false))}</Dialog></>;
}
/** For actions worth a second thought. */
export function Confirm<I>({ label, title, body, confirm, action, input, onDone, ...look }: { label: ReactNode; title: string; body: ReactNode; confirm: string; action: (i: I) => Promise<Result<unknown>>; input: I; onDone?: () => void; tone?: "primary" | "plain" | "quiet" | "danger"; small?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const a = useAction(action, { onDone: () => { setOpen(false); onDone?.(); } });
  return <><Button {...look} onClick={() => { a.clear(); setOpen(true); }}>{label}</Button>
    <Dialog open={open} onClose={() => setOpen(false)} title={title}>
      <div className="text-muted">{body}</div>
      {a.error && <Note tone="error" className="mt-4">{a.error.text}</Note>}
      <div className="mt-6 flex flex-wrap justify-end gap-2"><Button tone="quiet" onClick={() => setOpen(false)}>Cancel</Button><Button tone={look.tone === "danger" ? "danger" : "primary"} disabled={a.pending} onClick={() => a.run(input)}>{a.pending ? "Working…" : confirm}</Button></div>
    </Dialog></>;
}
/** A single click with progress and any refusal shown beside it. */
export function ActionButton<I>({ action, input, children, onDone, success, ...look }: { action: (i: I) => Promise<Result<unknown>>; input: I; children: ReactNode; onDone?: () => void; success?: string; tone?: "primary" | "plain" | "quiet" | "danger"; small?: boolean; className?: string; "aria-pressed"?: boolean; "aria-label"?: string }) {
  const a = useAction(action, { onDone, success });
  return <span className="inline-flex flex-wrap items-center gap-2"><Button {...look} disabled={a.pending} onClick={() => a.run(input)}>{children}</Button>{a.error && <span role="alert" className="text-sm text-danger">{a.error.text}</span>}{a.done && <span role="status" className="text-sm text-good">{a.done}</span>}</span>;
}
