import { api, json } from "@/lib/api";
import { poolPreview } from "@/modules/challenge/service";
import { selectionFiltersSchema } from "@/modules/challenge/types";

export async function POST(request: Request) {
  return api(request, async (user) => {
    const parsed = selectionFiltersSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "Those filters are not valid." }, 400);
    return json(await poolPreview(user.id, { timezone: user.tz, settings: user.settings }, parsed.data));
  });
}
