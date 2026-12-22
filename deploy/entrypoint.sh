#!/bin/sh
# First start on an empty volume: fill demo content (SEED_ON_EMPTY=0 to skip).
# IMPORT_ON_EMPTY=1 then replaces demo listings with the realgoodwin.com snapshot
# from seed-data/ (photos linked to the old CDN). Used on hosts without a persistent disk.
set -e
mkdir -p "$DATA_DIR" "$UPLOAD_DIR"
if [ ! -f "$DATA_DIR/site.db" ] && [ "${SEED_ON_EMPTY:-1}" = "1" ]; then
  echo "Empty database -> seeding demo data"
  node src/seed.js
  if [ "${IMPORT_ON_EMPTY:-0}" = "1" ] && [ -f seed-data/realgoodwin.json.gz ]; then
    echo "Importing realgoodwin.com snapshot"
    mkdir -p "$DATA_DIR/import"
    gunzip -c seed-data/realgoodwin.json.gz > "$DATA_DIR/import/realgoodwin.json"
    node src/import-realgoodwin.js --remove-demo --remote-photos > /dev/null
  fi
fi
# Copy photos still linked to the old CDN onto our disk, in the background (resumes after restarts).
if [ "${LOCALIZE_PHOTOS:-0}" = "1" ]; then
  MALLOC_ARENA_MAX=2 nice -n 10 node src/localize-photos.js &
fi
exec "$@"
