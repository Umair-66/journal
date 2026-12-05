#!/bin/sh
# Vercel's build for the api project (apps/api/vercel.json), run from apps/api.
#   1. build @jbi/shared and the api (nest build: decorator metadata intact)
#   2. copy the Crossref schemas next to the build: the function cannot reach
#      @jbi/shared through pnpm's symlinked node_modules
#   3. run the database migrations through the session pooler, when
#      MIGRATION_DATABASE_URL is set (Production only); a failed migration
#      fails the build, and the live deployment stays
set -e
cd ../..
pnpm --filter "@jbi/api..." build
rm -rf apps/api/dist/crossref-schemas
cp -R packages/shared/schemas/crossref apps/api/dist/crossref-schemas
if [ -n "$MIGRATION_DATABASE_URL" ]; then
  DATABASE_URL="$MIGRATION_DATABASE_URL" pnpm db:migrate
else
  echo "MIGRATION_DATABASE_URL is not set: migrations skipped"
fi
