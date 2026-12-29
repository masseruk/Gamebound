#!/bin/sh
# Starts as root only to hand the data folders to an ordinary user, then gives root up for good.
set -eu
umask 022
case "${1:-app}" in
  app) set -- node /app/dist/start.mjs ;;
  worker) set -- node /app/dist/worker.mjs ;;
  gamebound) shift; set -- node /app/dist/cli.mjs "$@" ;;
esac
if [ "$(id -u)" = 0 ]; then
  uid="${PUID:-1000}" gid="${PGID:-1000}"
  for name in media cache config backups; do
    dir="${DATA_DIR:-/data}/$name"
    mkdir -p "$dir"
    # Everything below was written by this user already, unless the folder itself belongs to somebody else.
    [ "$(stat -c %u:%g "$dir")" = "$uid:$gid" ] || chown -R "$uid:$gid" "$dir"
  done
  exec setpriv --reuid "$uid" --regid "$gid" --clear-groups --inh-caps=-all --bounding-set=-all --no-new-privs "$@"
fi
exec "$@"
