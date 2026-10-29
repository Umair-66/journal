# Agriome

Publishing platform for *Agriome — Journal of Agricultural Biosciences*.
Built from scratch: Next.js (SSR) public and editorial site, NestJS api,
PostgreSQL, Redis, S3-compatible storage.

| Document | Role |
| --- | --- |
| [`CLAUDE.md`](CLAUDE.md) | Working rules for this repository. Read first. |
| [`DELIVERY_PLAN.md`](DELIVERY_PLAN.md) | Phases, checklists, gates, tracking table. |
| [`REQUIREMENTS.md`](REQUIREMENTS.md) | What the system must do, tagged [STATED] / [DRAFTED] / [REQUIRED] / [OPEN]. |
| [`DECISIONS.md`](DECISIONS.md) | Every decision taken while building, with its reason. |
| [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) | OWASP top-10 review and open findings. |
| [`deploy/README.md`](deploy/README.md) | Putting the journal on a VPS: Caddy, TLS, backups. |

## Layout

```
apps/
  web/        Next.js 15, App Router — server-rendered on every public page
  api/        NestJS 11
packages/
  shared/     zod schemas and types used by web and api
  db/         numbered SQL migrations and the migration runner
```

## Prerequisites

- Node.js 22 (see `.nvmrc`)
- pnpm 10 — `npm install -g pnpm@10.34.6` (or `corepack enable`)
- Docker with Compose v2

## Start the stack

```sh
cp .env.example .env          # one .env at the root serves everything
pnpm install
docker compose up -d          # Postgres 15, Redis 7, MinIO, Mailpit
pnpm db:migrate               # apply migrations
pnpm dev                      # api on :4000, web on :3000
```

| Service | URL | Credentials |
| --- | --- | --- |
| Web | http://localhost:3000 | — |
| API health | http://localhost:4000/health | — |
| Postgres | `localhost:5432` | `agriome` / `agriome`, db `agriome` |
| Redis | `localhost:6379` | — |
| MinIO S3 API | http://localhost:9000 | `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` from `.env` |
| MinIO console | http://localhost:9001 | same |
| Mailpit (caught mail) | http://localhost:8025 | — |

`docker compose up` also runs a one-shot `minio-init` container that creates
the `agriome-private` bucket (no anonymous access) and the `agriome-public`
bucket (anonymous download, for published galleys).

Both apps validate their environment against the schemas in
`packages/shared/src/env.ts` at boot and refuse to start if anything is
missing. A unit test asserts `.env.example` satisfies those schemas.

Stop with `docker compose down`; add `-v` to wipe the volumes.

If another PostgreSQL already listens on 5432 (a Windows service, say), set
`POSTGRES_PORT=5433` in `.env` and use that port in `DATABASE_URL` and
`TEST_DATABASE_URL`.

## First users

Self-registration creates authors (and readers) only. Create the first
Journal Manager — and, for a demo, editors and reviewers — from the command
line; after that a Journal Manager creates users and grants roles at
`/admin/users`.

```sh
pnpm --filter @agriome/api user:create --email jm@example.org \
  --password 'a long passphrase' --given First --family Manager \
  --orcid 0000-0002-1234-5618 --affiliation 'Agriome' --country PK \
  --role journal_manager --role editor_in_chief
# section editors: --role section_editor --section <slug>   (slugs: GET /sections)
# reviewers:       --role reviewer --interests 'drought,wheat genetics'
```

Editorial roles must set up TOTP on first sign-in. In development,
`pnpm --filter @agriome/api totp --email <address>` prints the current code
for a user who has started enrolment (refused when `NODE_ENV=production`).

## Migrations

Migrations are plain SQL in `packages/db/migrations/`, named
`NNN_snake_case_name.sql` and applied in numeric order. Each runs in its own
transaction and is recorded in `schema_migrations` with a SHA-256 checksum.

```sh
pnpm db:migrate:dry-run   # apply every pending migration in one transaction, then roll back
pnpm db:migrate           # apply pending migrations
pnpm db:verify            # confirm every table declared in the migrations exists
```

The runner refuses to continue if an applied migration's file has changed, if
the database has a migration with no matching file, or if a new migration is
numbered below one already applied. **Migrations are additive: never edit one
that has been applied — add a new file.**

To point at a database other than the one in `.env`, set `DATABASE_URL` in the
environment; it takes precedence over `.env`.

## Tests and checks

```sh
pnpm typecheck   # tsc --noEmit in every package
pnpm lint        # eslint, whole repo
pnpm test        # vitest in every package (api: unit + integration)
pnpm build       # production builds of shared, api and web
pnpm --filter @agriome/api test:coverage
```

The api's integration tests run against a real PostgreSQL named by
`TEST_DATABASE_URL` (`.env.example` points at the compose Postgres). The suite
**drops and recreates** that database on every run and refuses unless its
name ends in `_test`. Mail is captured in-process and object storage is an
in-memory double, so Redis, MinIO and Mailpit are not needed for tests.

With the compose stack running, `INFRA_TESTS=1 pnpm --filter @agriome/api
test test/infra.spec.ts` also checks the real services: MinIO buckets and
presigned URLs, SMTP delivery to Mailpit, and the BullMQ scheduler on Redis.

Run one package's tests with `pnpm --filter @agriome/api test` (or
`@agriome/web`, `@agriome/shared`, `@agriome/db`).

### End-to-end on the real stack

With the compose stack and a built api running (`pnpm build`, then
`node apps/api/dist/main.js`), `pnpm --filter @agriome/api demo:e2e` drives
the whole publishing path through the api — registration, submission,
screening, two reviews, acceptance, copyedit, proof, galley, DOI, online
first, issue publication and a retraction — against real Postgres, MinIO,
Mailpit and Redis. Run it on a fresh database (`docker compose down -v`, then
`up -d` and `pnpm db:migrate`), with the deposit checks skipped
(`PUBLISH_GATE_SKIP_DEPOSITS=true`, as in `.env.example`) and the api started
with `RATE_LIMIT_ENABLED=false`: the demo signs in more than ten times a
minute from one address. Development only.

### OAI-PMH

The OAI-PMH endpoint is `/oai` (api), proxied at `<site>/oai`.
`tools/oai-validate.sh http://localhost:4000/oai [identifier]` validates live
responses against the official OAI-PMH and Dublin Core XML Schemas with
xmllint in Docker.

CI (`.github/workflows/ci.yml`) runs on every pull request and on pushes to
`main`:

1. **checks** — typecheck, lint, unit and integration tests (with a
   Postgres service)
2. **migrations** — against a throwaway Postgres 15 service container: dry-run,
   apply, verify every table exists, re-run to confirm it is a no-op
3. **restore-drill** — back up a seeded database and buckets, restore into a
   fresh database and buckets, compare every table and object
4. **preflight** — placeholders still in code, environment or database; a
   warning until go-live, then blocking

### Scholar tags, deposits and the self-audit

- Article pages carry Google Scholar `citation_*` tags in `<head>`;
  `apps/web/test/scholar-tags.test.tsx` compares them with a live OJS page's
  head (`apps/web/test/fixtures/scholar-head.html`).
- Crossref deposits are validated against the vendored 5.3.1 schema
  (`packages/shared/schemas/crossref`) before sending. Outside production only
  the sandbox can be reached, and with no `CROSSREF_USERNAME` nothing is sent
  at all. Tests use mock Crossref and preservation clients.
- `/admin/compliance` checks every HEC and DOAJ checkpoint live; a nightly job
  re-runs the publish gate on every published article.

## Backups

`scripts/backup.sh` dumps the database and copies both buckets into
`BACKUP_DIR`. `scripts/restore.sh <dir>` restores into an empty database.
`scripts/restore-drill.sh` does both and compares every table and bucket.
With the compose stack running:

```sh
TOOLS_IN_DOCKER=1 DOCKER_NETWORK=agriome_default \
  DATABASE_URL=postgres://agriome:agriome@postgres:5432/agriome S3_ENDPOINT=http://minio:9000 \
  bash scripts/restore-drill.sh
```

See `deploy/README.md` for the nightly job and the off-server copy.

## Beta and cutover

- `apps/api/node_modules/.bin/tsx scripts/seed-beta.ts --password '<pp>'`
  fills a beta with 8 board users, 20 reviewers and 5 manuscripts, all named
  as tests and marked `is_test`. `scripts/wipe-beta.ts --confirm` removes
  them. Seeding is refused on the production site.
- `apps/api/node_modules/.bin/tsx scripts/preflight.ts` fails while
  `0000-0000`, `10.XXXXX`, `[Publisher` or `[Street` remain in the source, the
  environment or the database.

## Dependency policy

`pnpm-workspace.yaml` sets `minimumReleaseAge` to 14 days: pnpm will not
resolve any package version, direct or transitive, published more recently
than that.
