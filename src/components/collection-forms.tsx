"use client";
import { useState } from "react";
import { editCollection, removeCollection } from "@/app/actions/library";
import { Confirm, Dialog } from "./dialog";
import { Button, Field, Note } from "./ui";
import { useAction } from "./use-action";

export function CollectionDialog({ collection, label, ...look }: { collection?: { id: string; name: string; description: string | null }; label: string; tone?: "primary" | "plain" | "quiet"; small?: boolean }) {
  const [open, setOpen] = useState(false), a = useAction(editCollection, { onDone: () => setOpen(false) });
  return <><Button {...look} onClick={() => { a.clear(); setOpen(true); }}>{label}</Button><Dialog open={open} onClose={() => setOpen(false)} title={collection ? "Edit collection" : "New collection"}><form className="space-y-5" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); a.run({ id: collection?.id, name: String(d.get("name")), description: String(d.get("description")) }); }}>
    <Field label="Name"><input name="name" className="field" required maxLength={80} autoFocus defaultValue={collection?.name} /></Field><Field label="Description"><input name="description" className="field" maxLength={500} defaultValue={collection?.description ?? ""} /></Field>{a.error && <Note tone="error">{a.error.text}</Note>}<Button type="submit" tone="primary" disabled={a.pending}>Save</Button></form></Dialog></>;
}
export const DeleteCollection = ({ id, name }: { id: string; name: string }) => <Confirm label="Delete" small tone="quiet" title={`Delete ${name}?`} body="Only the collection goes. The games in it stay in your library." confirm="Delete" action={removeCollection} input={id} />;
