import pg from 'pg';
import { databaseUrl } from './env.js';
import { declaredTables, loadMigrations } from './migrations.js';

// Confirms every table declared in the migrations exists in the database.
async function main(): Promise<void> {
  const expected = ['schema_migrations', ...declaredTables(loadMigrations())];

  const client = new pg.Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    const { rows } = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    const present = new Set(rows.map((row) => row.table_name));

    for (const table of expected) {
      console.log(`${present.has(table) ? 'ok     ' : 'MISSING'}  ${table}`);
    }

    const missing = expected.filter((table) => !present.has(table));
    if (missing.length > 0) {
      console.error(`${missing.length} table(s) missing.`);
      process.exitCode = 1;
    } else {
      console.log(`All ${expected.length} tables present.`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
