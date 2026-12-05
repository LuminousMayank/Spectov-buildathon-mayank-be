#!/bin/sh
set -eu

# Railway mounts the volume after the image is built. Make its root writable by Node.
if [ "$(id -u)" = 0 ]; then
  if [ -n "${DB_FILE:-}" ] && [ "$DB_FILE" != ':memory:' ]; then
    database_dir=$(dirname "$DB_FILE")
    mkdir -p "$database_dir"
    chown node:node "$database_dir"
  fi
  exec setpriv --reuid=node --regid=node --init-groups -- "$@"
fi

exec "$@"
