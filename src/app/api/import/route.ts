import { api, json } from "@/lib/api";
import { readBody } from "@/lib/body";
import { parseLibraryFile } from "@/modules/integrations/file-import";
import { requestImport } from "@/modules/integrations/service";

/** Without ?confirm=1 the file is only read and described, so the user sees what would happen first. */
export async function POST(request: Request) {
  return api(request, async (user) => {
    const p = new URL(request.url).searchParams, store = p.get("store");
    if (store !== "epic" && store !== "gog" && store !== "manual") return json({ error: "Choose where these games come from." }, 400);
    const parsed = parseLibraryFile((await readBody(request, 40 * 1024 * 1024)).toString("utf8"), store);
    const summary = { format: parsed.format, count: parsed.items.length, skipped: parsed.skipped, complete: parsed.complete, sample: parsed.items.slice(0, 5).map((i) => i.title), extras: parsed.items.filter((i) => i.metadata?.kind !== "game").length };
    if (p.get("confirm") !== "1") return json(summary);
    return json({ ...summary, runId: await requestImport(user.id, store, parsed.items, parsed.complete && p.get("complete") === "1") });
  });
}
