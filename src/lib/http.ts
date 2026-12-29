import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export class HttpError extends Error {
  constructor(message: string, readonly status?: number, readonly retryAfterMs?: number) {
    super(message);
    this.name = "HttpError";
  }
  /** Worth another attempt later: rate limits, server faults and network failures. */
  get transient() {
    return this.status === undefined || this.status === 429 || this.status >= 500;
  }
}

const blocked = new net.BlockList();
for (const [range, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(range, bits, "ipv4");
for (const [range, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]] as const)
  blocked.addSubnet(range, bits, "ipv6");

export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return isPrivateAddress(mapped);
  const family = net.isIP(address);
  if (!family) return true;
  if (family === 6 && /^::ffff:/i.test(address)) return true;
  return blocked.check(address, family === 6 ? "ipv6" : "ipv4");
}

export type FetchOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Only for servers the user configured themselves, such as RomM or ntfy on the home network. */
  allowPrivate?: boolean;
};
export type FetchResult = { status: number; headers: http.IncomingHttpHeaders; body: Buffer; url: string };

function once(url: URL, o: FetchOptions): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!o.allowPrivate && net.isIP(host) && isPrivateAddress(host)) {
      return reject(new HttpError("That address is on a private network.", 400));
    }
    // The address that is checked is the address that is connected to, so DNS cannot change in between.
    const lookup: net.LookupFunction = (name, options, callback) => {
      dns.lookup(name, { ...options, all: true }, (error, addresses) => {
        if (error) return callback(error, "", 0);
        const list = addresses as unknown as dns.LookupAddress[];
        if (!o.allowPrivate && list.some((a) => isPrivateAddress(a.address))) {
          return callback(Object.assign(new Error("That address is on a private network."), { code: "EPRIVATE" }), "", 0);
        }
        if ((options as dns.LookupAllOptions).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
        callback(null, list[0].address, list[0].family);
      });
    };
    const request = (url.protocol === "https:" ? https : http).request(url, {
      method: o.method ?? "GET",
      headers: {
        "user-agent": "Gamebound (self-hosted)", accept: "*/*", ...o.headers,
        ...(o.body === undefined ? {} : { "content-length": String(Buffer.byteLength(o.body)) }),
      },
      lookup, timeout: o.timeoutMs ?? 20_000, signal: AbortSignal.timeout((o.timeoutMs ?? 20_000) * 2),
    }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size <= (o.maxBytes ?? 20 * 1024 * 1024)) return void chunks.push(chunk);
        // Rejecting first matters: a short answer can already be complete, and destroying it then would raise an error nobody catches.
        reject(new HttpError("The response was too large.", 413));
        response.destroy();
      });
      response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks), url: url.href }));
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new HttpError(`${url.host} took too long to answer.`)));
    request.on("error", (error) => {
      if (error instanceof HttpError) return reject(error);
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EPRIVATE") return reject(new HttpError(error.message, 400));
      reject(new HttpError(`Could not reach ${url.host}${code ? ` (${code})` : ""}.`));
    });
    request.end(o.body);
  });
}

export async function fetchUrl(input: string, options: FetchOptions = {}): Promise<FetchResult> {
  let url = new URL(input);
  const origin = url.origin;
  for (let hop = 0; hop < 5; hop++) {
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new HttpError("Only web addresses are supported.", 400);
    if (url.username || url.password) throw new HttpError("Web addresses may not contain credentials.", 400);
    const result = await once(url, options);
    const location = result.headers.location;
    if (![301, 302, 303, 307, 308].includes(result.status) || !location) return result;
    url = new URL(location, url);
    // Never carry credentials, a request body or private-network access to another server.
    if (url.origin !== origin) options = { timeoutMs: options.timeoutMs, maxBytes: options.maxBytes };
  }
  throw new HttpError("Too many redirects.", 400);
}

export async function fetchJson<T = unknown>(url: string, options: FetchOptions = {}): Promise<T> {
  const r = await fetchUrl(url, { ...options, headers: { accept: "application/json", ...options.headers } });
  const host = new URL(url).host;
  if (r.status >= 400) {
    const after = Number(r.headers["retry-after"]);
    throw new HttpError(`${host} answered with status ${r.status}.`, r.status, Number.isFinite(after) && after > 0 ? after * 1000 : undefined);
  }
  try {
    return JSON.parse(r.body.toString("utf8")) as T;
  } catch {
    throw new HttpError(`${host} sent something that is not JSON. Check the address.`, 422);
  }
}

/** Spaces calls out so a provider's published rate limit is respected. */
export function throttle(minGapMs: number) {
  let next = 0;
  return async () => {
    const at = Math.max(Date.now(), next);
    next = at + minGapMs;
    if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now()));
  };
}
