# Database

PostgreSQL 16 or later. The schema is in [src/db/schema.ts](src/db/schema.ts), and migrations are in [drizzle/](drizzle). They run when the containers start, under an advisory lock, so two containers can start together.

## Rules that hold everywhere

- Every time is stored in UTC (`timestamptz`). Months and days are worked out in the user's timezone when they are needed. `monthly_challenges.month` is a plain date, the first of that local month, so it stays the same if the timezone changes.
- Every record belongs to a user, and every query names that user. Gamebound has one account today, but nothing in the data assumes it.
- What a provider said, what the user corrected, and what is shown are three different things: `game_metadata`, `game_overrides`, and the columns of `games`. The last is always rebuilt from the first two, so a correction survives every synchronisation and can be undone.
- History is added to, not rewritten. Playtime snapshots, coin transactions and monthly attempts stay as they were.
- Nothing a person wrote disappears at one click. Journal entries can be brought back for 30 days, and merged or deleted games are only marked (`deleted_at`).

## How it fits together

These tables also point to `users` through `user_id`, left out of the drawings to keep them readable: `achievement_snapshots`, `achievements`, `auth_sessions`, `award_categories`, `award_nominations`, `coin_accounts`, `coin_transactions`, `collections`, `completions`, `duplicate_suggestions`, `filter_presets`, `game_ownership`, `games`, `gaming_sessions`, `integration_accounts`, `journal_drafts`, `journal_entries`, `monthly_attempts`, `monthly_challenges`, `monthly_themes`, `notifications`, `own_genres`, `paired_devices`, `pairing_codes`, `playthroughs`, `playtime_adjustments`, `playtime_snapshots`, `push_subscriptions`, `reviews`, `screenshots`, `sync_runs`, `tags`, `theme_assignments`, `user_preferences`, `watched_folders`.

### Library and play

```mermaid
erDiagram
  collections ||--o{ collection_games : collection_id
  game_ownership ||--o{ achievements : ownership_id
  game_ownership ||--o{ playtime_snapshots : ownership_id
  games ||--o{ achievement_snapshots : game_id
  games ||--o{ achievements : game_id
  games ||--o{ collection_games : game_id
  games ||--o{ game_own_genres : game_id
  own_genres ||--o{ game_own_genres : genre_id
  games ||--o{ completions : game_id
  games ||--o{ duplicate_suggestions : game_a
  games ||--o{ duplicate_suggestions : game_b
  games ||--o{ game_metadata : game_id
  games ||--o{ game_overrides : game_id
  games ||--o{ game_ownership : game_id
  games ||--o{ game_tags : game_id
  games ||--o{ gaming_sessions : game_id
  games ||--o{ playthroughs : game_id
  games ||--o{ playtime_adjustments : game_id
  games ||--o{ playtime_snapshots : game_id
  games ||--o{ reviews : game_id
  playthroughs ||--o{ completions : playthrough_id
  playthroughs ||--o{ gaming_sessions : playthrough_id
  playthroughs ||--o| reviews : playthrough_id
  tags ||--o{ game_tags : tag_id
```

### Monthly challenge and coins

```mermaid
erDiagram
  games ||--o{ coin_transactions : game_id
  games ||--o{ completions : game_id
  games ||--o{ monthly_attempts : game_id
  games ||--o{ monthly_candidates : game_id
  games ||--o{ playthroughs : game_id
  monthly_attempts ||--o{ coin_transactions : attempt_id
  monthly_attempts ||--o{ completions : attempt_id
  monthly_challenges ||--o{ coin_transactions : challenge_id
  monthly_challenges ||--o{ monthly_attempts : challenge_id
  monthly_challenges ||--o{ monthly_shortlists : challenge_id
  monthly_shortlists ||--o{ monthly_attempts : shortlist_id
  monthly_shortlists ||--o{ monthly_candidates : shortlist_id
  monthly_themes ||--o{ monthly_challenges : theme_id
  monthly_themes ||--o{ theme_assignments : theme_id
  playthroughs ||--o{ completions : playthrough_id
  playthroughs ||--o{ monthly_attempts : playthrough_id
```

`coin_accounts` holds the current balance, one row for each user.

### Journal, screenshots, awards and notifications

```mermaid
erDiagram
  award_categories ||--o{ award_nominations : category_id
  games ||--o{ award_nominations : game_id
  games ||--o{ journal_entries : game_id
  games ||--o{ playthroughs : game_id
  games ||--o{ reviews : game_id
  games ||--o{ screenshots : game_id
  journal_entries ||--o{ award_nominations : entry_id
  journal_entries ||--o{ journal_entry_tags : entry_id
  journal_entries ||--o{ journal_screenshots : entry_id
  journal_entries ||--o| journal_drafts : entry_id
  monthly_challenges ||--o{ journal_entries : challenge_id
  notifications ||--o{ notification_deliveries : notification_id
  paired_devices ||--o{ screenshots : device_id
  playthroughs ||--o{ journal_entries : playthrough_id
  playthroughs ||--o| reviews : playthrough_id
  screenshots ||--o{ award_nominations : screenshot_id
  screenshots ||--o{ journal_screenshots : screenshot_id
  screenshots ||--o{ reviews : favourite_screenshot_id
  tags ||--o{ journal_entry_tags : tag_id
  watched_folders ||--o{ watched_paths : folder_id
```

### Standing alone

| Table | Purpose |
|---|---|
| `user_preferences` | Timezone, and settings as JSON checked by a schema |
| `auth_sessions`, `rate_limits` | Signed-in devices (as hashes) and counts of attempts |
| `integration_accounts` | One row for each connection, with its credentials encrypted |
| `sync_runs`, `jobs`, `backup_runs` | What the worker did, is doing and will do |
| `pairing_codes`, `push_subscriptions` | Short-lived codes for the companion; browsers that want push messages |
| `filter_presets` | Saved filters |
| `artwork_cache` | Where downloaded artwork is in the cache |

## What the database itself refuses

Application code can have mistakes, so the rules that matter most are also in the database:

| Rule | How |
|---|---|
| One challenge for each month | Unique `(user_id, month)` |
| One active game at a time | Partial unique index on `monthly_attempts` |
| One open shortlist | Partial unique index on `monthly_shortlists` |
| Only allowed changes of state | Trigger `challenge_transition_guard`, with the same list as the code. A test compares the two. |
| No coin paid twice | Unique `(user_id, idempotency_key)`. The key for a reward is its month. |
| A balance never below zero, and sums that add up | Check constraints |
| The coin ledger cannot be edited or deleted | Trigger `coin_ledger_guard`. Only the game it points to may change, when games are merged. |
| One live playthrough of a game | Partial unique index on `playthroughs` |
| A picture used in the journal cannot be deleted | `journal_screenshots.screenshot_id` restricts deletion |
| Ratings from 0 to 10 in halves | Check constraint |
| One notification for each event | Unique `(user_id, dedupe_key)` |

## The monthly states

```mermaid
stateDiagram-v2
  [*] --> AVAILABLE: the month begins
  AVAILABLE --> SHORTLIST_GENERATED: draw
  SHORTLIST_GENERATED --> SHORTLIST_GENERATED: free reroll, once
  SHORTLIST_GENERATED --> ACTIVE: choose
  ACTIVE --> SHORTLIST_GENERATED: free reroll, once
  ACTIVE --> COMPLETED: finish
  ACTIVE --> REPLACEMENT_AVAILABLE: abandon, paid
  REPLACEMENT_AVAILABLE --> SHORTLIST_GENERATED: draw
  AVAILABLE --> CLOSED: stop
  SHORTLIST_GENERATED --> CLOSED: stop
  ACTIVE --> CLOSED: stop
  REPLACEMENT_AVAILABLE --> CLOSED: stop
  ACTIVE --> UNFINISHED: the month ends
  AVAILABLE --> ARCHIVED: the month ends
  SHORTLIST_GENERATED --> ARCHIVED: the month ends
  REPLACEMENT_AVAILABLE --> ARCHIVED: the month ends
```

`COMPLETED` and `CLOSED` keep their state when the month ends, and `ended_at` is filled in. After that nothing about the month changes. If the server was off, the missing months are closed or marked as skipped the next time it runs or a page is opened, whichever comes first.

## Changing the schema

Edit `src/db/schema.ts`, run `npm run db:generate`, read the SQL it wrote, and commit both. Never edit a migration that has been released. A change that needs a trigger or moves data gets a hand-written migration: `npx drizzle-kit generate --custom`.
