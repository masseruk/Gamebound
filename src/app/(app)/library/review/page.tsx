import type { Metadata } from "next";
import { ReviewQueue } from "@/components/review-queue";
import { Empty, LinkButton, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { reviewQueue, reviewQueueCount } from "@/modules/library/service";

export const metadata: Metadata = { title: "Play history" };
export default async function Review() {
  const user = await requireUser(), [items, total] = await Promise.all([reviewQueue(user.id, 100), reviewQueueCount(user.id)]);
  return <><PageHeader title="Have you played these?" intro="Nothing says whether you have played these games, so they are kept out of the monthly draw until you do. Your answer is never changed by a sync." />
    {total ? <ReviewQueue items={items} total={total} /> : <Empty title="All confirmed" action={<LinkButton href="/library">Back to the library</LinkButton>}>Every game has a known history.</Empty>}</>;
}
