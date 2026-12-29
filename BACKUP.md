# Backup and restore

## What happens by itself

Every night at 03:00 the worker makes a backup, checks it, and keeps the latest 14. Settings, Backup changes all of that and shows how the last ones went.

Each backup is a folder that is complete on its own:

```
backups/gamebound-20270310-030004/
  database.dump     everything in the database
  media/            every original picture
  manifest.json     each file with its size and SHA-256
```

Unchanged pictures are shared between backups as hard links where the disk allows it, so fourteen backups take little more space than one. The queue of background work and signed-in sessions are left out, so you sign in again after restoring.

## Two things only you can do

1. **Keep a copy on another disk or machine.** Set `BACKUP_PATH` to another disk, or copy the folder with a tool you trust, such as `rsync -aH`, restic or Syncthing. A backup beside the original does not survive a dead disk.
2. **Keep the encryption key separately.** `DATA_PATH/config/secret.key` protects your saved Steam, RomM and other credentials. It is not in the backups on purpose, so that a stolen backup does not reveal them. Store it in your password manager. Without it a restore still brings back everything else, and you enter those credentials again.

## By hand

```sh
docker compose exec worker gamebound backup              # make one now
docker compose exec worker gamebound backup --no-media   # the database only
docker compose exec worker gamebound backups             # list them
docker compose exec worker gamebound verify gamebound-20270310-030004   # read and check every byte
```

## Restoring

This replaces the database with the backup, and puts back any picture that is missing. The backup is checked completely first. If one file is damaged, nothing is changed. The database is replaced in one step, or not at all.

```sh
docker compose stop app worker
docker compose run --rm worker gamebound restore gamebound-20270310-030004 --yes
docker compose up -d
```

## Moving to a new machine

1. Install Gamebound there with the same or a new `POSTGRES_PASSWORD`. Do not start it yet.
2. Copy `backups/` and `config/` into the new `DATA_PATH`.
3. Start only the database, restore, then start the rest:

```sh
docker compose up -d db
docker compose run --rm worker gamebound restore gamebound-20270310-030004 --yes
docker compose up -d
```

This exact path has been tested with the real containers: the database, media and cache were deleted, and the journal came back with its picture.

## Your data without Gamebound

Settings, Backup has a download of everything as plain JSON, one list for each kind of record. From the server: `docker compose exec worker gamebound export /data/backups/export.json`. Screenshots are ordinary image files in `media/screenshots`, named by their SHA-256. The JSON gives the original name of each. The export is for reading and for leaving. Only a backup can be restored.

## A yearly habit worth having

Restore the latest backup on another computer, using the steps for moving to a new machine, and look through the journal. A backup nobody has restored is a hope.
