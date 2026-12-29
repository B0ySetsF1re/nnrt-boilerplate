#!/bin/sh
# Checks that the project migrations make exactly the tables that the entities describe, as
# production needs. Run it with `npm run db:check -w @repo/api`, after a build. The migrations are
# run on the database that TYPEORM_* names, so it has to be empty, and is best thrown away afterwards.
set -eu
cd "$(dirname "$0")/.."

data_source=dist/database/data-source.js
if [ ! -f "$data_source" ]; then
  echo "$data_source is missing. Run \"npm run build\" first" >&2
  exit 1
fi

node dist/cli/check-empty-database.js
typeorm migration:run -d "$data_source"

# TypeORM needs a path, but writes nothing with --check. It exits 1 for a difference and for errors.
if output=$(typeorm migration:generate --check -d "$data_source" src/database/migrations/Check 2>&1); then
  echo "$output"
  exit 0
fi
echo "$output" >&2
case $output in
  *'Unexpected changes in database schema'*)
    echo 'No migration matches the current entities. Run "npm run migration:generate -w @repo/api -- src/database/migrations/<Name>".' >&2
    ;;
esac
exit 1
