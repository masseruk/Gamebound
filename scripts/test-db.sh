#!/usr/bin/env bash
# Starts a throwaway PostgreSQL for the tests on port 55432, using Docker or a local installation.
set -euo pipefail
DIR="${TMPDIR:-/tmp}/gamebound-test-pg"
case "${1:-start}" in
  start)
    if command -v pg_isready >/dev/null && pg_isready -q -h 127.0.0.1 -p 55432; then echo "Already running"; exit 0; fi
    BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
    if [ -n "$BIN" ]; then
      RUN=(); [ "$(id -u)" = 0 ] && RUN=(runuser -u postgres --)
      if [ ! -f "$DIR/PG_VERSION" ]; then
        mkdir -p "$DIR"; [ "$(id -u)" = 0 ] && chown postgres "$DIR"
        "${RUN[@]}" "$BIN/initdb" -D "$DIR" -U gamebound --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
      fi
      "${RUN[@]}" "$BIN/pg_ctl" -D "$DIR" -w -l "$DIR/log" -o "-p 55432 -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off" start >/dev/null
    else
      docker run -d --rm --name gamebound-test-pg -e POSTGRES_USER=gamebound -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:55432:5432 postgres:17-alpine >/dev/null
      for _ in $(seq 30); do docker exec gamebound-test-pg pg_isready -q && break; sleep 1; done
    fi
    echo "Test database ready on 127.0.0.1:55432" ;;
  stop)
    BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
    if [ -f "$DIR/PG_VERSION" ]; then RUN=(); [ "$(id -u)" = 0 ] && RUN=(runuser -u postgres --); "${RUN[@]}" "$BIN/pg_ctl" -D "$DIR" -m fast stop; else docker stop gamebound-test-pg; fi ;;
esac
