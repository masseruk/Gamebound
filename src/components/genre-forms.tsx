"use client";
import { useState } from "react";
import { editGenre, removeGenre } from "@/app/actions/library";
import { plural } from "@/lib/format";
import { Confirm, Dialog } from "./dialog";
import { Button, Field, Note } from "./ui";
import { useAction } from "./use-action";

export function GenreDialog({ genre, label, ...look }: { genre?: { id: string; name: string }; label: string; tone?: "primary" | "plain" | "quiet"; small?: boolean }) {
  const [open, setOpen] = useState(false), a = useAction(editGenre, { onDone: () => setOpen(false) });
  return <><Button {...look} aria-label={genre ? `${label} ${genre.name}` : undefined} onClick={() => { a.clear(); setOpen(true); }}>{label}</Button><Dialog open={open} onClose={() => setOpen(false)} title={genre ? "Rename genre" : "New genre"}>
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); a.run({ id: genre?.id, name: String(new FormData(e.currentTarget).get("name")) }); }}>
      <Field label="Name" hint={genre ? "Changes on every game, and in your saved filters and themes." : undefined}><input name="name" className="field" required maxLength={60} autoFocus defaultValue={genre?.name} /></Field>
      {a.error && <Note tone="error">{a.error.text}</Note>}<Button type="submit" tone="primary" disabled={a.pending}>Save</Button></form></Dialog></>;
}
export const DeleteGenre = ({ id, name, count }: { id: string; name: string; count: number }) => <Confirm label="Delete" small tone="quiet" title={`Delete ${name}?`} body={count ? `It is taken off ${plural(count, "game")}. The games stay in your library.` : "No game has it."} confirm="Delete" action={removeGenre} input={id} />;
