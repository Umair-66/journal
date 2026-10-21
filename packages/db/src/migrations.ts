import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const MIGRATIONS_DIR = resolve(import.meta.dirname, '../migrations');

// 001_initial_schema.sql → version 1, name "initial_schema"
const FILENAME = /^(\d+)_([a-z0-9_]+)\.sql$/;

export interface Migration {
  version: number;
  name: string;
  filename: string;
  sql: string;
  checksum: string;
}

// Line endings are normalised so a checkout on Windows and one on Linux
// produce the same checksum for the same migration.
export function checksum(sql: string): string {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

export function loadMigrations(dir: string = MIGRATIONS_DIR): Migration[] {
  const migrations: Migration[] = [];

  for (const filename of readdirSync(dir)) {
    if (!filename.endsWith('.sql')) continue;
    const match = FILENAME.exec(filename);
    if (!match?.[1] || !match[2]) {
      throw new Error(
        `Migration file "${filename}" does not match NNN_snake_case_name.sql`,
      );
    }
    const sql = readFileSync(join(dir, filename), 'utf8');
    migrations.push({
      version: Number(match[1]),
      name: match[2],
      filename,
      sql,
      checksum: checksum(sql),
    });
  }

  migrations.sort((a, b) => a.version - b.version);

  for (let i = 1; i < migrations.length; i++) {
    const prev = migrations[i - 1]!;
    const curr = migrations[i]!;
    if (prev.version === curr.version) {
      throw new Error(
        `Duplicate migration version ${curr.version}: ${prev.filename} and ${curr.filename}`,
      );
    }
  }

  return migrations;
}

// Table names declared by the migrations, used to verify a migrated database.
export function declaredTables(migrations: Migration[]): string[] {
  const tables = new Set<string>();
  const pattern = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi;
  for (const migration of migrations) {
    for (const match of migration.sql.matchAll(pattern)) {
      if (match[1]) tables.add(match[1].toLowerCase());
    }
  }
  return [...tables];
}
