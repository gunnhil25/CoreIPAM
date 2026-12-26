#!/bin/sh
set -e

DB_PATH="${COREIPAM_DB_PATH:-/data/coreipam.db}"
DATA_DIR="$(dirname "$DB_PATH")"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown -R coreipam:coreipam "$DATA_DIR" 2>/dev/null || true

  if su -s /bin/sh coreipam -c "test -w '$DATA_DIR' && { [ ! -e '$DB_PATH' ] || test -w '$DB_PATH'; }" 2>/dev/null; then
    exec setpriv --reuid=10001 --regid=10001 --clear-groups "$@"
  fi

  echo "Warning: $DATA_DIR is not writable by uid 10001 (coreipam); starting without dropping privileges." >&2
fi

exec "$@"
