import pg from 'pg';
import { databaseUrl } from './env.js';
import { loadMigrations } from './migrations.js';
import { runMigrations } from './runner.js';

const dryRun = process.argv.includes('--dry-run');

// --dry-run applies the pending migrations to a throwaway copy of the target
// (CREATE DATABASE … TEMPLATE), exactly as a real run would — one transaction
// per file — and drops the copy. The target is only read. A single rolled-back
// transaction is not enough: Postgres refuses to use an enum value in the
// transaction that added it (014 adds article types that 015 uses), so the
// old dry-run failed on migrations that apply fine (Phase 5, finding H-3).
// Postgres may refuse to copy a database other sessions are using, and a copy
// taken under live writes is not guaranteed consistent: run it in CI, or
// against a restored copy of production (scripts/restore-drill.sh), not
// against the live database.
async function dryRunOnCopy(): Promise<void> {
  const target = new URL(databaseUrl());
  const source = decodeURIComponent(target.pathname.slice(1));
  if (!/^[a-z0-9_]+$/.test(source)) throw new Error(`Unexpected database name "${source}"`);
  const copy = `${source}_dryrun_${Date.now().toString(36)}`.slice(0, 63);

  const maintenance = new URL(target);
  maintenance.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: maintenance.toString() });
  await admin.connect();
  try {
    try {
      await admin.query(`CREATE DATABASE "${copy}" TEMPLATE "${source}"`);
    } catch (error) {
      if ((error as { code?: string }).code === '55006') {
        throw new Error(`"${source}" is in use, so it cannot be copied for a dry-run. Run the dry-run against a restored copy (scripts/restore-drill.sh), not the live database.`, { cause: error });
      }
      throw error;
    }
    const url = new URL(target);
    url.pathname = `/${copy}`;
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    try {
      const migrations = loadMigrations();
      const { applied, alreadyApplied } = await runMigrations(client, migrations, {
        log: (line) => console.log(`[dry-run] ${line}`),
      });
      console.log(
        `[dry-run] ${migrations.length} migration file(s); ${alreadyApplied} previously applied; ` +
          `${applied.length} would be applied now. Checked on a copy of "${source}", since dropped.`,
      );
    } finally {
      await client.end();
    }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS "${copy}" WITH (FORCE)`).catch(() => {});
    await admin.end();
  }
}

async function main(): Promise<void> {
  if (dryRun) return dryRunOnCopy();
  const migrations = loadMigrations();
  const client = new pg.Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    const { applied, alreadyApplied } = await runMigrations(client, migrations, {
      log: (line) => console.log(line),
    });
    console.log(`${migrations.length} migration file(s); ${alreadyApplied} previously applied; ${applied.length} applied now.`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
