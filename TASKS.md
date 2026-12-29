# Tasks

## Needs you

These could not be tested without your accounts or devices. Details are in [INTEGRATIONS.md](INTEGRATIONS.md#live-checks) and [DEPLOYMENT.md](DEPLOYMENT.md).

- [ ] Install on ZimaOS with `docker/zimaos-compose.yml`
- [ ] Steam with a real key
- [ ] RomM with a real server
- [ ] IGDB with a real client ID
- [ ] An Epic or GOG list from Heroic or Legendary
- [ ] The companion on a Windows desktop: tray icon, pairing, a new Steam screenshot, start with Windows
- [ ] ntfy, email, and Web Push on a phone over HTTPS
- [ ] Copy `config/secret.key` to a safe place, and send backups to a second disk

## Done

- [x] Phases 1 to 8 of the [roadmap](ROADMAP.md)
- [x] Unit and database tests, including simultaneous requests, daylight saving and leap years
- [x] Browser tests on a production build: a new user's first months, the journal, and every page on desktop, phone and a 320-pixel screen with accessibility rules
- [x] The companion's tests, on Linux and on Windows
- [x] The HTTP routes: strangers, other websites, and what a paired PC may do
- [x] The containers: installed, backed up, emptied, restored
- [x] 10,000 games
- [x] Version 1.0.0 published: server image and Windows companion

## Known limits

- Time imported from Steam can be placed only between two synchronisations. Nothing from before the first one can be dated.
- Steam does not report games shared by family members.
- On an iPhone, push works only after adding the app to the Home Screen.
- The companion is not signed, so Windows warns the first time.
- An import of 10,000 new games takes some seconds, in the background.
