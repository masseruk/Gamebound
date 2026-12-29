# Working on Gamebound

@AGENTS.md

A private, self-hosted game library, monthly challenge and journal. Read ARCHITECTURE.md first, then DATABASE.md if you touch the rules. DECISIONS.md explains choices that look odd. TASKS.md has what is open.

## Commands

```sh
npm run dev  |  npm run dev:worker
npm run typecheck && npm run lint
npm run test:unit                      # a second
npm run test:db                        # about half a minute, needs PostgreSQL client tools
npm run test:db -- journal             # one file
npm run build && npm run test:e2e      # about two minutes
cd companion && go vet . && GOOS=windows go vet . && go test .
```

`scripts/test-db.sh start` gives you the throwaway PostgreSQL on port 55432. Playwright reuses servers on 3101 and 3102 if they are already running, so stop them after a rebuild. Do not run two Vitest processes for the `db` project at once: they share a template database.

## Rules

- Rules belong in `src/modules`, never in pages or components. Everything takes a `userId` and filters by it.
- Use `now()` from `lib/clock` for anything a rule depends on. Never compare months in UTC.
- Any new monthly move goes in `machine.ts`, in a new migration for the trigger, and in the tests.
- Coins move only through `modules/coins`, with an idempotency key.
- Refuse with `UserError` and a sentence a person can act on.
- Never write to RomM, a watched folder or a user's screenshots. Never ask for a shop password. Never call an undocumented login.
- Requests to other servers go through `lib/http`. `allowPrivate` is only for servers the user typed in.
- After a server action that ends the state its own button belongs to, delay the refresh, or the message disappears with the button. See `CompleteDialog`.
- Released migrations are never edited.
- Wording: plain sentences, sentence case, no exclamation marks. Say what happened and what to do.
- Text at 4.5:1 contrast, targets of 24 px or more, and nothing that works only on hover. `pages.spec.ts` checks this on every page.

## Traps already met

- `web-push` has named exports only. Import it as a namespace.
- `src/app/globals.css` uses `@theme inline`, so the accent can change inside a page.
- `src/lib/colour.ts` repeats two surface colours from `globals.css`. Change both.
- Editor JSON has objects without a prototype, which React will not send to the server. It is copied first.
- After a large import PostgreSQL needs `analyze`, or the library page takes seconds. The importer does it.
- `next build` copies a local `data/` folder into its output. `scripts/build-server.mjs` removes it.
