import "server-only";
import { UserError } from "./errors";

/** Reads an upload while counting, so an oversized or dishonest request is cut off early. */
export async function readBody(request: Request, max: number): Promise<Buffer> {
  const tooBig = () => new UserError(`Files can be at most ${Math.round(max / 1048576)} MB.`);
  if (Number(request.headers.get("content-length") ?? 0) > max) throw tooBig();
  if (!request.body) throw new UserError("The upload was empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > max) throw tooBig();
    chunks.push(chunk);
  }
  if (!size) throw new UserError("The upload was empty.");
  return Buffer.concat(chunks);
}
export const isUuid = (v: string | null | undefined): v is string => !!v && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
