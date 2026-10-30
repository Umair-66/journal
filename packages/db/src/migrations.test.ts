import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checksum, declaredTables, loadMigrations } from './migrations.js';
import { pendingMigrations } from './runner.js';
import * as shared from '@agriome/shared';

const dirs: string[] = [];

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'agriome-migrations-'));
  dirs.push(dir);
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('loadMigrations', () => {
  it('orders by numeric version, not by filename', () => {
    const dir = fixture({
      '010_ten.sql': 'SELECT 10;',
      '002_two.sql': 'SELECT 2;',
      '001_one.sql': 'SELECT 1;',
    });
    expect(loadMigrations(dir).map((m) => m.version)).toEqual([1, 2, 10]);
  });

  it('rejects duplicate versions', () => {
    const dir = fixture({ '001_a.sql': 'SELECT 1;', '1_b.sql': 'SELECT 1;' });
    expect(() => loadMigrations(dir)).toThrow(/Duplicate migration version 1/);
  });

  it('rejects badly named files', () => {
    const dir = fixture({ 'initial.sql': 'SELECT 1;' });
    expect(() => loadMigrations(dir)).toThrow(/does not match/);
  });

  it('ignores non-sql files', () => {
    const dir = fixture({ '001_a.sql': 'SELECT 1;', 'README.md': '# notes' });
    expect(loadMigrations(dir)).toHaveLength(1);
  });
});

describe('checksum', () => {
  it('is identical for CRLF and LF line endings', () => {
    expect(checksum('SELECT 1;\r\nSELECT 2;\r\n')).toBe(checksum('SELECT 1;\nSELECT 2;\n'));
  });
});

describe('pendingMigrations', () => {
  const dir = () =>
    fixture({ '001_a.sql': 'SELECT 1;', '002_b.sql': 'SELECT 2;', '003_c.sql': 'SELECT 3;' });

  it('returns only unapplied migrations', () => {
    const migrations = loadMigrations(dir());
    const applied = [{ version: 1, name: 'a', checksum: migrations[0]!.checksum }];
    expect(pendingMigrations(migrations, applied).map((m) => m.version)).toEqual([2, 3]);
  });

  it('throws when an applied migration has been edited', () => {
    const migrations = loadMigrations(dir());
    const applied = [{ version: 1, name: 'a', checksum: 'stale' }];
    expect(() => pendingMigrations(migrations, applied)).toThrow(/has changed since it was applied/);
  });

  it('throws when the database has a migration with no file', () => {
    const migrations = loadMigrations(dir());
    const applied = [{ version: 9, name: 'gone', checksum: 'x' }];
    expect(() => pendingMigrations(migrations, applied)).toThrow(/no matching file/);
  });

  it('throws when a new migration is numbered below the latest applied one', () => {
    const migrations = loadMigrations(dir());
    const applied = [
      { version: 1, name: 'a', checksum: migrations[0]!.checksum },
      { version: 3, name: 'c', checksum: migrations[2]!.checksum },
    ];
    expect(() => pendingMigrations(migrations, applied)).toThrow(/older than the latest applied/);
  });
});

describe('the initial schema', () => {
  it('declares every table the platform depends on', () => {
    expect(declaredTables(loadMigrations().filter((m) => m.version === 1)).sort()).toEqual(
      [
        'articles',
        'audit_events',
        'contributors',
        'editorial_decisions',
        'email_log',
        'issues',
        'review_assignments',
        'review_reports',
        'sections',
        'submission_files',
        'submission_rounds',
        'submissions',
        'user_roles',
        'users',
      ].sort(),
    );
  });
});

describe('shared enums', () => {
  // packages/shared mirrors the SQL enums for validation; drift would let the
  // api accept a value the database rejects, or refuse one it accepts.
  const sql = loadMigrations()
    .map((m) => m.sql)
    .join('\n');

  // The CREATE TYPE, then every later ALTER TYPE … ADD VALUE in migration
  // order, honouring BEFORE and AFTER.
  function sqlEnum(name: string): string[] {
    const match = new RegExp(`CREATE TYPE ${name} AS ENUM \\(([^;]*?)\\);`, 's').exec(sql);
    if (!match?.[1]) throw new Error(`enum ${name} not found`);
    const values = [...match[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
    const added = new RegExp(`ALTER TYPE ${name} ADD VALUE '([a-z_]+)'(?:\\s+(BEFORE|AFTER)\\s+'([a-z_]+)')?`, 'g');
    for (const [, value, where, anchor] of sql.matchAll(added)) {
      const at = anchor ? values.indexOf(anchor) : values.length;
      if (at < 0) throw new Error(`${name}: ${where} '${anchor}' names no existing value`);
      values.splice(where === 'AFTER' ? at + 1 : at, 0, value!);
    }
    return values;
  }

  it.each([
    ['role_name', shared.ROLE_NAMES],
    ['submission_stage', shared.SUBMISSION_STAGES],
    ['article_type', shared.ARTICLE_TYPES],
    ['file_kind', shared.FILE_KINDS],
    ['review_status', shared.REVIEW_STATUSES],
    ['recommendation', shared.RECOMMENDATIONS],
    ['decision_kind', shared.DECISION_KINDS],
  ] as const)('%s matches', (name, values) => {
    expect(sqlEnum(name)).toEqual([...values]);
  });
});
