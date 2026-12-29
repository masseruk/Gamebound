# Integrations

What each service allows, how Gamebound uses it, and what has and has not been checked against the real thing. Researched in December 2026. Providers change, so look at the linked pages before changing an adapter.

| Source | How | Needs | Playtime | Achievements |
|---|---|---|---|---|
| Steam | Official Web API | A free API key, and Game details set to Public | Yes | Yes |
| RomM | Its own REST API, read only | Address, and an API token or password | No | No |
| Epic Games | File import | Legendary, Heroic or a spreadsheet | No | No |
| GOG | File import | Heroic, an exporter or a spreadsheet | No | No |
| Anything else | CSV or JSON, or by hand | A Title column | If the file has it | No |
| IGDB | Official API, for game details | A free Twitch developer application | Length estimates | No |

**Tested here:** every adapter's logic, against recorded shapes of each service's answers, including wrong keys, private profiles, rate limits, empty answers and damaged files. **Not tested here:** the live services, because that needs your accounts. See [Live checks](#live-checks).

Credentials are encrypted before they are stored (AES-256-GCM), never sent to the browser, and removed from logs. Gamebound never asks for a Steam, Epic Games or GOG password.

## Steam

Connect it in Settings, Libraries. You need:

1. An API key from <https://steamcommunity.com/dev/apikey>. Any domain name will do, for example `localhost`. The account must have spent at least five US dollars, which is Steam's rule.
2. Your profile address, custom name or 17-digit SteamID.
3. In Steam: Profile, Edit Profile, Privacy Settings, **Game details: Public**, and "Always keep my total playtime private" switched off. Your own key does not get round this setting.

| Used for | Interface |
|---|---|
| Owned games and playtime | `IPlayerService/GetOwnedGames` ([documentation](https://partner.steamgames.com/doc/webapi/IPlayerService)) |
| Achievements and dates | `ISteamUserStats/GetPlayerAchievements`, `GetSchemaForGame`, `GetGlobalAchievementPercentagesForApp` ([documentation](https://partner.steamgames.com/doc/webapi/ISteamUserStats)) |
| Profile name and custom addresses | `ISteamUser` ([community reference](https://developer.valvesoftware.com/wiki/Steam_Web_API)) |
| Description, genres, modes | `store.steampowered.com/api/appdetails` |

- The library is read once a day. While you are playing something, playtime and achievements are read once an hour. Both can be changed.
- Steam gives totals, not sessions. Gamebound stores the total each time it looks, and places the difference in the days between two looks. That is why such time is shown as "about".
- The official pages do not list the fields of `GetOwnedGames` or any rate limits. `rtime_last_played` is widely reported but undocumented, so it is optional here.
- `appdetails` is Steam's own but undocumented. Gamebound asks slowly, at about one request every 1.6 seconds, because roughly 200 in five minutes is what others report. If it disappears, games keep what they have and IGDB fills the gap.
- If Steam hides everything, playtime counts as unknown and never as "not played". If Steam suddenly returns an empty library, nothing is changed.
- Family-shared games are not listed by this interface.

## RomM

Gamebound reads RomM and has no code that writes to it. It never touches ROM files.

- **Address:** as seen from the container. For RomM on the same machine use `http://host.docker.internal:<port>`, or the machine's address on your network.
- **Sign-in:** a client API token (RomM 4.x: your profile, then API tokens; it needs `roms.read` and `platforms.read`), or a user name and password for older versions. A viewer account is enough. [RomM's documentation](https://docs.romm.app/latest/).
- **Used:** `GET /api/heartbeat`, `/api/platforms`, `/api/roms`, and cover images.
- Each platform can be left out. Regions and revisions are kept as separate copies of one game.
- Owning a ROM says nothing about having played it, so these games wait in the review queue unless RomM has a last-played date.
- RomM's answers grow with each release. Only `id` and `platform_id` are essential. Everything else is optional, and an entry that cannot be read is skipped and counted.

## Epic Games

Epic offers no interface for reading your own library. Its [web services](https://dev.epicgames.com/docs/web-api-ref) are for game developers and show only their own products. Tools that do read libraries sign in as Epic's launcher. Gamebound does not do that. Use a tool you already trust and import its file:

- **[Legendary](https://github.com/derrod/legendary):** `legendary list --json > epic.json`
- **[Heroic Games Launcher](https://heroicgameslauncher.com):** the file `store_cache/legendary_library.json` in Heroic's settings folder. On Windows that is `%APPDATA%\heroic`, on Linux `~/.config/heroic`.
- **A spreadsheet** saved as CSV.

Import again whenever you like. Known games are updated, and new ones are added. With a full Legendary or Heroic list, games that are missing from it are marked as no longer owned.

## GOG

GOG has no official interface either. The [unofficial one](https://gogapidocs.readthedocs.io) works only with the client identity of GOG Galaxy itself, which Gamebound does not borrow. Import instead:

- **Heroic:** the file `store_cache/gog_library.json` in the same folder as above.
- **GOG Galaxy 2.0:** any exporter that writes CSV with a Title column.
- **A spreadsheet** saved as CSV.

## Files of your own

CSV with commas, semicolons or tabs, or a JSON list of objects. Only a title is needed. These columns are understood, under several common names: `title`, `platform`, `id`, `playtime minutes`, `hours`, `last played`, `release date`, `genres`, `developer`, `publisher`, `description`, `dlc`, `main story hours`, `cover`. A preview is shown before anything is added.

## IGDB

Optional, and the best source of genres, themes, countries, franchises and lengths, which the monthly filters use.

1. Turn on two-factor authentication for a Twitch account.
2. Register an application at <https://dev.twitch.tv/console>, with any name, `https://localhost` as the only redirect, and type Confidential.
3. Enter the client ID and a new secret in Settings, Libraries.

Games are matched by their Steam, GOG or Epic ID first. Otherwise the title has to match exactly one main game, with the year and platform agreeing. If there is doubt, nothing is matched, and you can choose from a search on the game's page. IGDB allows four requests a second, and Gamebound keeps below that. It is free for non-commercial use. [Documentation](https://api-docs.igdb.com).

## HowLongToBeat

It has no interface, and tools that use it copy its pages. Gamebound does not. Lengths come from IGDB: the main story, or the usual time with some extras where only that is known. Editions, remasters and ports use the length of the original if they have none. IGDB has no length at all for many smaller and older games. You can enter those yourself under Edit details.

## Notifications

| Channel | Setup |
|---|---|
| ntfy | The address and topic, and a token if the topic is protected. Your own server on the home network works. |
| Email | Any SMTP server. |
| Web Push | HTTPS, then allow it in each browser. See [DEPLOYMENT.md](DEPLOYMENT.md#push-notifications). |

Each can be tried with the test button in Settings, Notifications.

## Live checks

These need real accounts or devices. Each takes a minute or two.

- [ ] **Steam:** connect, and compare the number of games and one playtime with Steam. Look at one game's achievements.
- [ ] **RomM:** connect with a token, compare the number of games on one platform, and check that covers appear. The fields `metadatum`, `rom_user` and `regions` were taken from knowledge of RomM's source rather than from published documentation. If genres or last-played dates are missing, look there first (`src/modules/integrations/romm.ts`).
- [ ] **Epic and GOG through Heroic or Legendary:** import a real file. The field names come from those projects' source, not from a published format.
- [ ] **IGDB:** connect, and see whether genres and lengths appear over the next minutes.
- [ ] **ntfy, email and Web Push:** press each test button.

## Adding another source

Write a `LibraryProvider` (`src/modules/integrations/types.ts`) with `test`, `fetchLibrary` and, if it applies, `fetchAchievements`. Register it in `PROVIDERS`, give it a name in `labels.ts`, and add a form. The importer, duplicate handling, history and error handling need no change.
