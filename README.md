# Agriome

Publishing platform for *Agriome — Journal of Agricultural Biosciences*.
Built from scratch: Next.js (SSR) public and editorial site, NestJS api,
PostgreSQL, Redis, S3-compatible storage.

| Document | Role |
| --- | --- |
| [`CLAUDE.md`](CLAUDE.md) | Working rules for this repository. Read first. |
| [`DELIVERY_PLAN.md`](DELIVERY_PLAN.md) | Phases, checklists, gates, tracking table. |
| [`REQUIREMENTS.md`](REQUIREMENTS.md) | What the system must do, tagged [STATED] / [DRAFTED] / [REQUIRED] / [OPEN]. |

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
pnpm test        # vitest in every package
pnpm build       # production builds of shared, api and web
```

Run one package's tests with `pnpm --filter @agriome/api test` (or
`@agriome/web`, `@agriome/shared`, `@agriome/db`).

CI (`.github/workflows/ci.yml`) runs on every pull request and on pushes to
`main`:

1. **checks** — typecheck, lint, unit tests
2. **migrations** — against a throwaway Postgres 15 service container: dry-run,
   apply, verify every table exists, re-run to confirm it is a no-op

## Dependency policy

`pnpm-workspace.yaml` sets `minimumReleaseAge` to 14 days: pnpm will not
resolve any package version, direct or transitive, published more recently
than that.
