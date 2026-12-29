import { redirect } from "next/navigation";
import { accentVars } from "@/components/game";
import { Shell } from "@/components/shell";
import { TimerBar } from "@/components/timer-bar";
import { APP_NAME } from "@/lib/brand";
import { requireUser } from "@/lib/session";
import { getCurrent } from "@/modules/challenge/service";
import { unreadCount } from "@/modules/notifications/service";
import { countScreenshots } from "@/modules/screenshots/service";
import { runningTimer } from "@/modules/tracking/service";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  if (!user.setupDone) redirect("/setup");
  const [month, unread, inbox, timer] = await Promise.all([getCurrent(user.id, { timezone: user.tz, settings: user.settings }), unreadCount(user.id), countScreenshots(user.id, ["inbox"]), runningTimer(user.id)]);
  const { dynamicAccent, accent } = user.settings.appearance;
  return <div style={accentVars((dynamicAccent && month.current?.game.accent) || accent)}><Shell name={APP_NAME} unread={unread} inbox={inbox} timer={timer && <TimerBar gameId={timer.gameId} title={timer.title} startedAt={timer.startedAt.toISOString()} />}>{children}</Shell></div>;
}
