import { sql } from "drizzle-orm";
import { db } from "@/db";
import { achievements, completions, games, journalEntries, monthlyAttempts, monthlyChallenges, reviews, screenshots } from "@/db/schema";
import { DateTime } from "luxon";

export type Memory = { kind: "entry" | "screenshots" | "completion" | "achievements" | "selection" | "review"; year: number; gameId: string | null; gameTitle: string | null; accent: string | null; ids: string[]; title: string | null; excerpt: string | null; count: number; rating: number | null };

/** Which calendar days count as "today". 29 February's memories are shown on 28 February in ordinary years. */
export function anniversaryDays(day: string): string[] {
  const d = DateTime.fromISO(day, { zone: "utc" });
  const md = d.toFormat("MM-dd");
  return md === "02-28" && !d.isInLeapYear ? ["02-28", "02-29"] : [md];
}

/** Everything recorded on this date in earlier years, except for games the user has hidden. */
export async function memoriesFor(userId: string, day: string, tz: string): Promise<Memory[]> {
  const days = sql`(${sql.join(anniversaryDays(day).map((d) => sql`${d}`), sql`, `)})`;
  const year = Number(day.slice(0, 4));
  const on = (c: ReturnType<typeof sql>) => sql`to_char(${c} at time zone ${tz}, 'MM-DD') in ${days} and extract(year from ${c} at time zone ${tz}) < ${year}`;
  const y = (c: ReturnType<typeof sql>) => sql`extract(year from ${c} at time zone ${tz})::int`;
  const visible = sql`(g.id is null or (g.deleted_at is null and not g.hide_memories))`;
  const { rows } = await db.execute(sql`
    select 'completion' as kind, ${y(sql`x.completed_at`)} as year, g.id as "gameId", g.title as "gameTitle", g.accent, array_agg(x.id::text) as ids, null as title, null as excerpt, count(*)::int as count, null::float as rating
      from ${completions} x join ${games} g on g.id = x.game_id where x.user_id = ${userId} and ${on(sql`x.completed_at`)} and ${visible} group by 2, g.id
    union all select 'entry', ${y(sql`x.entry_at`)}, g.id, g.title, g.accent, array[x.id::text], x.title, left(x.content_text, 280), 1, null
      from ${journalEntries} x left join ${games} g on g.id = x.game_id where x.user_id = ${userId} and x.deleted_at is null and ${on(sql`x.entry_at`)} and ${visible}
    union all select 'selection', ${y(sql`x.selected_at`)}, g.id, g.title, g.accent, array[to_char(c.month, 'YYYY-MM')], null, null, 1, null
      from ${monthlyAttempts} x join ${games} g on g.id = x.game_id join ${monthlyChallenges} c on c.id = x.challenge_id where x.user_id = ${userId} and x.status <> 'rerolled' and ${on(sql`x.selected_at`)} and ${visible}
    union all select 'review', ${y(sql`x.reviewed_at`)}, g.id, g.title, g.accent, array[x.id::text], null, left(x.body_text, 280), 1, x.overall::float
      from ${reviews} x join ${games} g on g.id = x.game_id where x.user_id = ${userId} and ${on(sql`x.reviewed_at`)} and ${visible}
    union all select 'screenshots', ${y(sql`x.captured_at`)}, g.id, g.title, g.accent, (array_agg(x.id::text order by x.favourite desc, x.captured_at))[1:6], null, null, count(*)::int, null
      from ${screenshots} x left join ${games} g on g.id = x.game_id where x.user_id = ${userId} and x.status = 'library' and not x.spoiler and ${on(sql`x.captured_at`)} and ${visible} group by 2, g.id
    union all select 'achievements', ${y(sql`x.unlocked_at`)}, g.id, g.title, g.accent, (array_agg(x.name order by x.global_percent nulls last))[1:4], null, null, count(*)::int, null
      from ${achievements} x join ${games} g on g.id = x.game_id where x.user_id = ${userId} and x.unlocked and not x.unlock_estimated and ${on(sql`x.unlocked_at`)} and ${visible} group by 2, g.id
    order by year desc, kind`);
  return rows as Memory[];
}
