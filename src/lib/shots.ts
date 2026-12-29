import "server-only";
import type { GridShot } from "@/components/shot-grid";
import { formatDate, toLocalInput } from "@/lib/time";
import type { listScreenshots } from "@/modules/screenshots/service";
export const gridShots = (rows: Awaited<ReturnType<typeof listScreenshots>>, tz: string): GridShot[] => rows.map(({ s, gameTitle }) => ({ id: s.id, width: s.width, height: s.height, caption: s.caption ?? "", name: s.originalFilename, spoiler: s.spoiler, favourite: s.favourite, inbox: s.status === "inbox", date: formatDate(s.capturedAt, tz) + (s.capturedEstimated ? " (estimated)" : ""), input: toLocalInput(s.capturedAt, tz), gameId: s.gameId, gameTitle, reason: s.matchReason }));
