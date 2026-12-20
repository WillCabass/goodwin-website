#!/bin/sh
# First start on an empty volume: fill demo content (SEED_ON_EMPTY=0 to skip).
set -e
mkdir -p "$DATA_DIR" "$UPLOAD_DIR"
if [ ! -f "$DATA_DIR/site.db" ] && [ "${SEED_ON_EMPTY:-1}" = "1" ]; then
  echo "Empty database -> seeding demo data"
  node src/seed.js
fi
exec "$@"
