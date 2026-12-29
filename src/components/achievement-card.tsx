import { Trophy } from "lucide-react";
import { remoteIcon } from "@/lib/icon";
type A = { name: string; description: string | null; iconUrl: string | null; globalPercent: number | null; gameTitle?: string };
export function AchievementCard({ a }: { a: A }) {
  return (
    <div className="flex max-w-md items-center gap-4 rounded-md border border-line bg-surface p-3 font-sans text-base leading-snug">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {a.iconUrl ? <img src={remoteIcon(a.iconUrl)} alt="" width={52} height={52} loading="lazy" className="size-13 shrink-0 rounded-sm bg-raised" /> : <span aria-hidden className="grid size-13 shrink-0 place-items-center rounded-sm bg-raised"><Trophy size={22} className="text-accent" /></span>}
      <span className="min-w-0"><span className="block font-semibold">{a.name}</span>{a.description && <span className="hint block">{a.description}</span>}{a.globalPercent !== null && <span className="hint block">Unlocked by {a.globalPercent.toFixed(1)}% of players</span>}</span>
    </div>
  );
}
