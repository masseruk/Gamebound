# Architecture

```mermaid
flowchart LR
  B[Browser or phone] -->|pages, actions| A[app: Next.js]
  C[Windows companion] -->|device token| A
  A --> D[(PostgreSQL)]
  W[worker] --> D
  A --> M[/media, cache/]
  W --> M
  W -->|read only| F[/watched folder/]
  W --> S[Steam, RomM, IGDB]
  W --> N[ntfy, email, Web Push]
  W --> K[/backups/]
```

One codebase makes one image that runs as two services. The **app** answers requests and never waits for another company's server, apart from "test this connection" and artwork it has not cached yet. The **worker** does everything slow or timed. They share nothing except the database and the data folders, and the database is also the job queue. There is no Redis and no message broker to look after.

## Where things are

```
src/app/            pages, server actions (actions/) and HTTP routes (api/)
src/components/     interface parts. "use client" only where there is interaction
src/modules/        the rules, one folder for each subject, with no knowledge of pages
src/worker/         the queue's handlers, and the once-a-minute tick
src/cli/            the gamebound command, and the demonstration library
src/db/             schema, connection and migrations runner
src/lib/            time, HTTP, encryption, logging, colour
drizzle/            migrations
companion/          the Windows program, in Go
docker/             entry point, health check and the ZimaOS file
tests/              unit, db (against a real PostgreSQL) and e2e (a real browser)
```

A request goes: page or action, then module, then database. Server actions run through `src/lib/action.ts`, which checks the session, validates the input with a schema, turns known refusals into messages and logs the rest. Modules throw `UserError` for anything a person should read.

## The parts worth knowing before changing them

**Monthly challenge** (`modules/challenge`). `machine.ts` lists every allowed move, and a database trigger holds the same list. Every change locks the user's row first, so two browser tabs take turns. `ensureMonth` closes the past and opens the present. It runs before any page is read and every minute in the worker, and it is safe to run at any time. What a month looked like (shortlist, theme, reasons, balance) is copied into it, so later changes to a game do not alter history.

**Eligibility** (`eligibility.ts`). Each rule is one SQL condition with a sentence. The same list draws the shortlist, counts the pool and explains on a game's page why it cannot be drawn.

**Library** (`modules/library`). `games` is what you see. `game_ownership` is one row for each copy in each shop. The importer joins a copy to an existing game only if it is certain: the same IGDB ID, or the same title from another PC shop with compatible years. Anything less becomes a suggestion for you to decide. Separating two copies is remembered.

**Playtime** (`modules/tracking/playtime.ts`). For each copy, the total is the larger of what the platform reports and what you recorded yourself in sessions that the platform also counts. Other sessions and corrections are added. For a period, the growth between two synchronisations is used, and marked as approximate.

**Play history.** Played, never played or not known. Only a source that reports a total of zero counts as "never played". Your own answer always wins.

**Journal** (`modules/journal`). Entries are JSON documents, never HTML. `doc.ts` removes anything it does not know when saving, and `rich-doc.tsx` renders only what it knows. Drafts go to the browser's storage at once and to the server a moment later. Saving compares timestamps, so a second device cannot silently overwrite the first.

**Screenshots** (`modules/screenshots`). Files are kept byte for byte under their SHA-256, which also prevents duplicates. Thumbnails are made when first asked for, in the cache. New arrivals from a folder or the companion wait in an inbox with a suggested game and the reason for it.

**Jobs** (`modules/jobs`). `for update skip locked`, retries with growing pauses, and keys that stop the same work being queued twice. A crash puts the work back in the queue at the next start.

**Time** (`lib/clock.ts`, `lib/time.ts`). Rules never call `new Date()` for "now"; they call `now()`, which tests can move. Months are calculated in the user's timezone, so months with a clock change have the right length.

**Appearance.** The accent colour is taken from the current game's cover and moved in lightness until text in it is readable (`lib/colour.ts`). Month spines, the fallback covers and the serif titles follow one idea: a shelf of bound volumes.

## Security

| Risk | Answer |
|---|---|
| Stolen password file | Argon2id |
| Stolen session | Random token, stored only as a hash, `HttpOnly`, `SameSite=Lax`, `Secure` over HTTPS, 30 days, and can be ended in Settings |
| Guessing | Limits for each user name and address |
| Forged requests | Server actions compare the origin; other writing routes check `Origin`; the companion uses a token and no cookie |
| Script injection | No stored HTML, a Content Security Policy, and only `http(s)`, `mailto` and local links |
| Hostile images | The type is found from the content, SVG is refused, and pixels and bytes are limited |
| Path tricks | File names never become paths. Watched folders are resolved, links included, and must stay inside the mount |
| Requests to the internal network | Addresses are checked at the moment of connecting, so DNS cannot change in between. Only servers you configured may be private |
| Leaked credentials | AES-256-GCM with a key kept outside the database; never sent to the browser; removed from logs |
| A lost companion PC | Its token can only add screenshots, and can be revoked |
| A broken container | Ordinary user, no capabilities, read-only file system, no Docker socket |

The Content Security Policy allows inline scripts, because the framework needs them on pages that are rendered per request. With no stored HTML there is no route to put one there.

## Speed

Measured on the development machine with 10,000 games: a filtered and sorted library page took 65 ms in the database, the filter lists 33 ms, a first import 16 seconds and a repeat synchronisation 3 seconds. Lists are loaded a page at a time, images are sent at the size they are shown, and pages send little script.
