import { createServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { untilReady } from "@/db/ready";
import { APP_NAME } from "@/lib/brand";

/**
 * Starts the website once its database is ready. Until then a small page says what it is waiting for,
 * because the framework would otherwise answer "Internal Server Error" until someone restarts it.
 */
let problem = { title: "Starting", help: "This takes a few seconds." };
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="5"><title>${escape(APP_NAME)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:1.5rem;box-sizing:border-box;background:#121315;color:#ece8df;font:1.05rem/1.6 system-ui,sans-serif}main{max-width:34rem}h1{font:600 1.9rem/1.2 Georgia,serif;margin:0 0 .75rem}p{margin:0 0 1rem}small{color:#a9a69e}</style></head>
<body><main><h1>${escape(problem.title)}</h1><p>${escape(problem.help)}</p><small>${escape(APP_NAME)} tries again every few seconds, and this page follows.</small></main></body></html>`;

const waiting = createServer((req, res) => {
  const json = req.url?.startsWith("/api/");
  res.writeHead(503, { "content-type": json ? "application/json" : "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "5", connection: "close" });
  res.end(json ? JSON.stringify({ status: problem.title, error: problem.title }) : page());
});
const quit = () => process.exit(0);
process.on("SIGTERM", quit).on("SIGINT", quit);
waiting.listen(Number(process.env.PORT || 3000), process.env.HOSTNAME || "0.0.0.0");
await untilReady((p) => { problem = p; });
await new Promise((done) => { waiting.close(done); waiting.closeAllConnections(); });
process.off("SIGTERM", quit).off("SIGINT", quit);
process.env.GAMEBOUND_READY = "1";
await import(pathToFileURL(path.resolve(process.env.SERVER_FILE || "server.js")).href);
