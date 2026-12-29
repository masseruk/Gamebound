"use client";
import { useRouter } from "next/navigation";
import { discardDraft } from "@/app/actions/journal";
import type { Result } from "@/lib/action";
import { Confirm } from "./dialog";
export function DeleteEntry({ id, action }: { id: string; action: (i: string) => Promise<Result<unknown>> }) {
  const router = useRouter();
  return <Confirm label="Delete" tone="quiet" title="Delete this entry?" body="It stays under Recently deleted for 30 days, so you can bring it back. Its screenshots stay in your library either way." confirm="Delete" action={action} input={id} onDone={() => router.replace("/journal")} />;
}
export const DiscardDraft = ({ id }: { id: string }) => <Confirm label="Discard" small tone="quiet" title="Discard this draft?" body="What you wrote in it will be gone." confirm="Discard" action={discardDraft} input={id} />;
