import { api } from "@/lib/api";
import { exportJson } from "@/modules/backup/service";

export async function GET(request: Request) {
  return api(request, async (user) => {
    const source = exportJson(user.id), encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async pull(c) { const { value, done } = await source.next(); if (done) c.close(); else c.enqueue(encoder.encode(value)); },
      async cancel() { await source.return(undefined); },
    });
    return new Response(stream, { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="gamebound-export-${new Date().toISOString().slice(0, 10)}.json"`, "cache-control": "no-store" } });
  });
}
