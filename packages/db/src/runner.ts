import type { ClientBase } from 'pg';
import type { Migration } from './migrations.js';

// Arbitrary constant; serialises concurrent runners against the same database.
const ADVISORY_LOCK_KEY = 72_617_001;

const CREATE_TRACKING_TABLE = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version     integer PRIMARY KEY,
    name        text NOT NULL,
    checksum    text NOT NULL,
    applied_at  timestamptz NOT NULL DEFAULT now()
  )`;

export interface RunOptions {
  log?: (line: string) => void;
}

export interface RunResult {
  applied: Migration[];
  alreadyApplied: number;
}

interface AppliedRow {
  version: number;
  name: string;
  checksum: string;
}

// Applies pending migrations in version order, each in its own transaction,
// recording each in schema_migrations. A dry-run runs this on a copy of the
// database (cli.ts): one rolled-back transaction cannot use enum values its
// earlier migrations added.
export async function runMigrations(
  client: ClientBase,
  migrations: Migration[],
  { log = () => {} }: RunOptions = {},
): Promise<RunResult> {
  await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);
  try {
    await client.query(CREATE_TRACKING_TABLE);

    const { rows } = await client.query<AppliedRow>(
      'SELECT version, name, checksum FROM schema_migrations ORDER BY version',
    );
    const pending = pendingMigrations(migrations, rows);

    if (pending.length === 0) log('No pending migrations.');

    for (const migration of pending) {
      log(`applying ${migration.filename}`);
      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [migration.version, migration.name, migration.checksum],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(
          `Migration ${migration.filename} failed: ${(error as Error).message}`,
          { cause: error },
        );
      }
    }

    return { applied: pending, alreadyApplied: rows.length };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]);
  }
}

// Migrations are additive and never edited once applied. Refuse to run if the
// database has a migration the files do not, or a file has changed since.
export function pendingMigrations(
  migrations: Migration[],
  applied: AppliedRow[],
): Migration[] {
  const byVersion = new Map(migrations.map((m) => [m.version, m]));

  for (const row of applied) {
    const file = byVersion.get(row.version);
    if (!file) {
      throw new Error(
        `Database has migration ${row.version} (${row.name}) but no matching file exists.`,
      );
    }
    if (file.checksum !== row.checksum) {
      throw new Error(
        `Migration ${file.filename} has changed since it was applied. ` +
          'Applied migrations must never be edited; add a new migration instead.',
      );
    }
  }

  const appliedVersions = new Set(applied.map((row) => row.version));
  const pending = migrations.filter((m) => !appliedVersions.has(m.version));

  const latestApplied = Math.max(0, ...appliedVersions);
  const outOfOrder = pending.find((m) => m.version < latestApplied);
  if (outOfOrder) {
    throw new Error(
      `Migration ${outOfOrder.filename} is older than the latest applied ` +
        `migration (${latestApplied}). Renumber it above ${latestApplied}.`,
    );
  }

  return pending;
}
