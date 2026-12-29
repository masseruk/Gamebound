# Gamebound

Choose one game a month, play it, and keep a journal worth rereading. Gamebound is a private web app for your own server: a library drawn from the shops you use, a monthly challenge with a little coin economy, and a gaming journal with your screenshots in it.

![The home page, with this month's game](docs/images/home.webp)

| | |
|---|---|
| ![Library](docs/images/library.webp) | ![Journal](docs/images/journal.webp) |
| ![Calendar](docs/images/calendar.webp) | ![Statistics](docs/images/stats.webp) |

The pictures show the built-in demonstration library. Its games are invented.

## What it does

- **Library.** Steam and RomM synchronise by themselves. Epic Games, GOG and anything else come in through a file. Copies of one game in several shops become one game.
- **Game of the Month.** A shortlist of five games you have never played, one free reroll, coins for finishing, and a price for giving up.
- **Journal.** A proper editor with screenshots, galleries, spoilers and achievements. Drafts are saved as you type, even offline.
- **Everything around it.** Playthroughs, sessions and a timer, achievements, reviews, a calendar, On this day, statistics, a yearly review and your own awards.
- **Screenshots.** Upload them, watch a folder, or let the small Windows companion send them.
- **Yours.** One container for the app, one for background work, one for PostgreSQL. No telemetry. Checked backups, and a plain JSON export.

## Install

You need Docker with Compose. For ZimaOS, a reverse proxy or HTTPS, see [DEPLOYMENT.md](DEPLOYMENT.md).

```sh
git clone https://github.com/masseruk/Gamebound.git && cd Gamebound
cp .env.example .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" .env
docker compose up -d --build
```

Open `http://<your server>:3000` and follow the setup. The first person to open it creates the only account, so do that straight away.

| To | Run |
|---|---|
| Update | `git pull && docker compose up -d --build` |
| Back up now | `docker compose exec worker gamebound backup` |
| Restore | see [BACKUP.md](BACKUP.md) |
| See what is happening | `docker compose logs -f app worker` |
| Reset a password | `docker compose exec worker gamebound reset-password <user name>` |

## Develop

You need Node 22 or later, and PostgreSQL 16 or later with its client tools (`pg_dump`, `pg_restore`).

```sh
npm ci                        # install dependencies
cp .env.example .env          # then set DATABASE_URL, near the end of the file
npm run db:migrate            # apply migrations
npm run db:seed:dev           # optional: invented data, for an empty development database only
npm run dev                   # the web app, on http://localhost:3000
npm run dev:worker            # background work, in a second terminal
```

| Check | Command |
|---|---|
| Types and lint | `npm run typecheck && npm run lint` |
| Unit and database tests | `npm test` (starts a throwaway PostgreSQL if `TEST_DATABASE_URL` is not set) |
| Browser tests | `npm run build && npm run test:e2e` |
| Production build | `npm run build` |
| Companion | `cd companion && go test ./... && ./build.sh` |
| New migration after a schema change | `npm run db:generate` |

## Documents

[User guide](docs/USER_GUIDE.md) · [Windows companion](docs/COMPANION.md) · [Deployment](DEPLOYMENT.md) · [Backup](BACKUP.md) · [Integrations](INTEGRATIONS.md) · [Architecture](ARCHITECTURE.md) · [Database](DATABASE.md) · [Decisions](DECISIONS.md) · [Roadmap](ROADMAP.md) · [Tasks](TASKS.md)
