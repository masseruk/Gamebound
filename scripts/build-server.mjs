// Bundles the worker and the command line tool into dist/. Packages with native parts stay outside the bundle.
import { rmSync } from "node:fs";
import { build } from "esbuild";

await build({
  entryPoints: { worker: "src/worker/index.ts", cli: "src/cli/index.ts", start: "src/server/start.ts" },
  outdir: "dist", bundle: true, platform: "node", target: "node22", format: "esm", outExtension: { ".js": ".mjs" }, splitting: true, chunkNames: "chunk-[hash]",
  external: ["sharp", "@node-rs/argon2", "pg", "pg-native", "nodemailer", "web-push"],
  alias: { "server-only": "./tests/server-only.ts" },
  tsconfig: "tsconfig.json", sourcemap: "linked", logLevel: "info",
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
// The file tracer sweeps up a local data folder if there is one. Personal data never belongs in a build.
rmSync(".next/standalone/data", { recursive: true, force: true });
