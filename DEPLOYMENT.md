# Deployment

Gamebound runs as three containers: `app` (the website), `worker` (synchronisation, screenshots, notifications, backups) and `db` (PostgreSQL 17). Together they use about 200 MB of memory when idle, and more while importing. Any 64-bit x86 machine from the last ten years will do. An Intel NUC is ample.

- [Docker Compose](#docker-compose)
- [ZimaOS](#zimaos)
- [Settings in the environment](#settings-in-the-environment)
- [Folders](#folders)
- [HTTPS and a reverse proxy](#https-and-a-reverse-proxy)
- [Updating](#updating)
- [When something is wrong](#when-something-is-wrong)

## Docker Compose

```sh
git clone https://github.com/masseruk/Gamebound.git && cd Gamebound
cp .env.example .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" .env
nano .env                       # set BASE_URL to the address you will use
docker compose up -d --build
```

Open that address at once and create your account. Until you do, anyone who can reach the page can create it. Afterwards nobody can create another.

`--build` makes the image on your own machine, which takes a few minutes and about 2 GB of space while it works. Leave `--build` out to download the published image instead.

## ZimaOS

ZimaOS installs apps from a Compose file and downloads the published image, `ghcr.io/masseruk/gamebound:latest`.

1. In Files, create a folder `AppData/gamebound` on the storage you want to use. The storage that Files calls **ZimaOS-HD** is `/DATA` in a Compose file, so the folder is `/DATA/AppData/gamebound`. Other disks are under `/media/<storage name>/`.
2. Open [docker/zimaos-compose.yml](docker/zimaos-compose.yml) in a text editor. If the folder is not on ZimaOS-HD, replace `/DATA` with the path of your disk. Replace all three `CHANGE_ME` with one long password of letters and digits, and `BASE_URL` with the address you will use, such as `http://192.168.1.20:3000`. If port 3000 is taken, change the number before the colon in `"3000:3000"`, and in `port_map` and `BASE_URL`.
3. On the dashboard choose **+**, **Install a customized app**, **Import**, **Docker Compose**. Paste the file, **Submit**, then **Install**.
4. Open Gamebound from its new icon and create your account.

If you would rather build the image yourself, turn on SSH in ZimaOS's settings and run this before step 3:

```sh
git clone https://github.com/masseruk/Gamebound.git && cd Gamebound
docker build -t ghcr.io/masseruk/gamebound:latest .
```

To publish a new version later, create a release with a tag such as `v1.0.1` on GitHub. The Release workflow builds the image and the companion.

RomM on the same NUC: use `http://host.docker.internal:<RomM's port>` as its address in Gamebound, because `localhost` inside a container means the container itself.

The import steps come from the ZimaOS documentation. The Compose file has been checked for validity, and the same containers have been run with ordinary Docker, but this has not yet been tried on a ZimaOS machine.

## Settings in the environment

| Variable | Default | Meaning |
|---|---|---|
| `POSTGRES_PASSWORD` | none | Needed. The database password. Any characters are fine. Fixed when the database is first created. |
| `BASE_URL` | `http://localhost:3000` | The address in your browser. Used for links in notifications and for Web Push. |
| `PORT` | `3000` | Port on the server. |
| `GAMEBOUND_IMAGE` | `ghcr.io/masseruk/gamebound:latest` | The image to run. |
| `DATA_PATH` | `./data` | Database, media, cache and configuration. |
| `BACKUP_PATH` | `./data/backups` | Backups. Best on another disk. |
| `WATCH_PATH` | `./data/watch` | Screenshots to watch, mounted read only. |
| `PUID`, `PGID` | `1000` | The user that owns the files. |
| `TZ` | `Europe/London` | Time zone of the logs. Yours is chosen in the setup. |
| `APP_SECRET` | empty | Encrypts saved credentials. Empty means a key is made in the configuration folder. |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy, so that sign-in limits apply to each visitor. |
| `MAX_UPLOAD_MB` | `50` | Largest picture. |
| `WORKER_CONCURRENCY` | `2` | Background jobs at once, 1 to 8. |
| `LOG_LEVEL` | `info` | `info`, `warn`, `error` or `silent`. |

Without Compose you can also set `DATABASE_URL`, or `DATABASE_HOST` with `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB`; and `DATA_DIR`, or `MEDIA_DIR`, `CACHE_DIR`, `CONFIG_DIR` and `BACKUP_DIR` one by one.

## Folders

| In the container | Holds | If you lose it |
|---|---|---|
| `/data/media` | Original screenshots and your own artwork | Gone, unless backed up |
| `/data/config` | The encryption key and the Web Push keys | Saved credentials have to be entered again |
| `/data/backups` | Backups | |
| `/data/cache` | Thumbnails and downloaded artwork | Nothing. It is made again |
| `/watch` | Your screenshot folder, read only | |

The database is in `DATA_PATH/postgres`. Never copy that folder while the database runs. Use a backup.

The containers begin as root for a moment, only to give the data folders to `PUID:PGID`. Gamebound then runs as that user with no capabilities, on a read-only file system. It needs neither a privileged container nor the Docker socket.

## HTTPS and a reverse proxy

On your own network plain HTTP works. You need HTTPS to install Gamebound as an app on your phone, for push notifications, and before you let it be reached from outside. A private network such as Tailscale or WireGuard is safer than opening a port.

Set `BASE_URL=https://games.example.net` and `TRUST_PROXY=true`, run `docker compose up -d`, and point the proxy at port 3000. The proxy must pass on the original `Host`. Gamebound needs an address of its own: a path such as `example.net/games` does not work.

**Caddy**

```
games.example.net {
	reverse_proxy 192.168.1.20:3000
}
```

**Nginx**

```nginx
server {
  listen 443 ssl;
  server_name games.example.net;
  # ssl_certificate and ssl_certificate_key go here
  client_max_body_size 60m;
  location / {
    proxy_pass http://192.168.1.20:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

**Nginx Proxy Manager:** add a proxy host for port 3000, choose a certificate, turn on Force SSL, and put `client_max_body_size 60m;` under Advanced.

### Push notifications

Web Push needs HTTPS with a certificate the device trusts. The message passes, encrypted, through the push service of the browser's maker (Google, Mozilla, Apple or Microsoft), so the server needs access to the internet. On an iPhone or iPad, add Gamebound to the Home Screen first. Phones may delay a notification to save power. If you want none of that, use ntfy on your own server, or email.

## Updating

```sh
docker compose exec worker gamebound backup
git pull
docker compose up -d --build
```

With a published image, use `docker compose pull && docker compose up -d` for the last two. On ZimaOS, pull or build the image again and restart the app. The database is brought up to date when the containers start. To go back to an older version, restore the backup made before the update, because an older version cannot read a newer database.

PostgreSQL stays at version 17. Moving to a later major version means making a backup, starting with an empty database folder, and restoring.

## When something is wrong

| What you see | What to do |
|---|---|
| "Waiting for the database" | Ordinary for a minute after installing or restarting. If it stays, look at the app's log. `ENOTFOUND db` means that the containers do not share a network, which happens on ZimaOS if the `networks` lines are missing from the Compose file. Otherwise the `db` container is not running, and its own log says why. |
| "The database refused the password" | The database keeps the password it was created with. Put the old one back, or change it as described below. |
| "Internal Server Error" on every page | Version 1.0.0 gave up if the database was late. Restart the app, and update. |
| "Set POSTGRES_PASSWORD in .env" | You have no `.env` next to `docker-compose.yml`, or the password is empty. |
| `password authentication failed` in the log | The password was changed after the database was created. Put the old one back, or change it inside: `docker compose exec db psql -U gamebound -c "alter user gamebound password 'new'"`. |
| A folder is marked as not writable in the setup | `PUID` and `PGID` do not match a user who may write there. This is common on network shares, where root cannot change owners either. |
| Sign-in works but every button fails behind a proxy | The proxy does not pass on `Host`. See above. |
| The page never finishes loading after an update | `docker compose logs app worker`. A failed migration is explained there and changes nothing. |
| Forgotten password | `docker compose exec worker gamebound reset-password <user name>` |
| Synchronisation fails | Settings, Integrations shows the reason. [INTEGRATIONS.md](INTEGRATIONS.md) explains the usual ones. |

`docker compose ps` should show all three containers as healthy.
