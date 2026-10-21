import pg from 'pg';
import { databaseUrl } from './env.js';
import { loadMigrations } from './migrations.js';
import { runMigrations } from './runner.js';

const dryRun = process.argv.includes('--dry-run');

async function main(): Promise<void> {
  const migrations = loadMigrations();
  const client = new pg.Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    const { applied, alreadyApplied } = await runMigrations(client, migrations, {
      dryRun,
      log: (line) => console.log(line),
    });
    console.log(
      `${migrations.length} migration file(s); ${alreadyApplied} previously applied; ` +
        `${applied.length} ${dryRun ? 'would be ' : ''}applied now.`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
