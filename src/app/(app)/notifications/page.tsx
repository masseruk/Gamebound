import type { Metadata } from "next";
import Link from "next/link";
import { readNotifications } from "@/app/actions/settings";
import { ActionButton } from "@/components/dialog";
import { Empty, LinkButton, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { formatDate } from "@/lib/time";
import { listNotifications } from "@/modules/notifications/service";

export const metadata: Metadata = { title: "Notifications" };
export default async function Notifications() {
  const user = await requireUser(), list = await listNotifications(user.id);
  return <><PageHeader title="Notifications">{list.some((n) => !n.readAt) && <ActionButton action={readNotifications} input={undefined}>Mark all as read</ActionButton>}<LinkButton href="/settings/notifications" tone="quiet">Choose what you get</LinkButton></PageHeader>
    {list.length ? <ul className="max-w-3xl divide-y border-y">{list.map((n) => <li key={n.id} className="flex items-start gap-4 py-4"><span className={n.readAt ? "mt-2 size-2 shrink-0" : "mt-2 size-2 shrink-0 rounded-full bg-accent"} />{!n.readAt && <span className="sr-only">Unread.</span>}<div className="min-w-0 flex-1">{n.url ? <Link href={n.url} className="font-semibold hover:text-accent">{n.title}</Link> : <p className="font-semibold">{n.title}</p>}<p className="text-muted">{n.body}</p><p className="hint mt-1">{formatDate(n.createdAt, user.tz, "d LLLL, HH:mm")}</p></div>{!n.readAt && <ActionButton action={readNotifications} input={n.id} small tone="quiet">Mark as read</ActionButton>}</li>)}</ul> : <Empty title="No notifications">New selections, deadlines and problems will show up here.</Empty>}</>;
}
