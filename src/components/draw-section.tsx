import { getOpenShortlist, poolPreview, rerollStatus } from "@/modules/challenge/service";
import { emptyFilters, selectionFiltersSchema, type ThemeSnapshot } from "@/modules/challenge/types";
import { themeForMonth } from "@/modules/challenge/themes";
import { facets, listPresets, reviewQueueCount } from "@/modules/library/service";
import type { Challenge } from "@/db/schema";
import type { SessionUser } from "@/lib/session";
import { DrawPanel, Shortlist } from "./draw";

/** Whatever the month needs next: filters to draw with, or the shortlist already drawn. Used in setup and on the month page. */
export async function DrawSection({ user, challenge, theme }: { user: SessionUser; challenge: Challenge; theme: ThemeSnapshot | null }) {
  const prefs = { timezone: user.tz, settings: user.settings };
  if (challenge.state === "SHORTLIST_GENERATED") {
    const [open, reroll] = await Promise.all([getOpenShortlist(challenge.id), rerollStatus(challenge, prefs)]);
    if (open) return <Shortlist key={open.shortlist.id} id={open.shortlist.id} reveal={user.settings.appearance.reveal} reroll={{ allowed: reroll.allowed, reason: reroll.reason }} eligible={open.shortlist.eligibleCount}
      candidates={open.candidates.map(({ candidate, game }) => ({ id: game.id, snapshot: { ...candidate.snapshot, ttbMain: candidate.snapshot.ttbMain ?? game.typicalLength }, coverUrl: game.coverUrl, accent: game.accent }))} />;
  }
  const empty = { ...emptyFilters(), includeUnknownLength: user.settings.selection.includeUnknownLength };
  const [choices, presets, pool, review, off] = await Promise.all([facets(user.id), listPresets(user.id, "selection"), poolPreview(user.id, prefs, empty), reviewQueueCount(user.id), challenge.themeDisabled ? themeForMonth(user.id, challenge.month) : null]);
  return <DrawPanel key={challenge.id + challenge.state} initial={empty} empty={empty} facets={choices} theme={theme && { name: theme.name, description: theme.description }} themeOff={challenge.themeDisabled} offTheme={off?.name ?? null} size={user.settings.selection.shortlistSize} pool={pool} review={review}
    presets={presets.flatMap((p) => { const f = selectionFiltersSchema.safeParse(p.filters); return f.success ? [{ id: p.id, name: p.name, filters: f.data }] : []; })} />;
}
