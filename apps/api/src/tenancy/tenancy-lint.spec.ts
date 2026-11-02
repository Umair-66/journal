import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TENANT_TABLES } from './tables';

// Phase 9: every query on a table that holds journal data names the journal.
// The data-access functions take the journal as a required parameter; this
// test is the backstop that makes forgetting it a failing build. It reads
// every SQL string in the api's source and fails on any statement that
// touches a journal table without mentioning journal_id.
//
// The schema side — which tables carry journal_id, NOT NULL — is asserted
// against the migrated database in test/tenancy.spec.ts, with the same list
// (tables.ts).

// Statements that may touch a journal table without naming the journal,
// each with its reason. Matched by file and a fragment of the statement.
const ALLOWED: { file: string; fragment: string; why: string }[] = [];

const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'scripts' ? [] : files(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

// String literals that hold SQL: template literals (their ${…} parts left
// in place) and single-quoted strings.
function sqlStrings(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/`((?:[^`\\]|\\.)*)`|'((?:[^'\\\n]|\\.)*)'/g)) {
    const s = m[1] ?? m[2] ?? '';
    if (/\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b/.test(s) || /\b(FROM|JOIN)\s+[a-z_]+\s+[a-z]+\b/.test(s)) out.push(s);
  }
  return out;
}

function tablesIn(sql: string): string[] {
  return [...sql.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+([a-z_]+)/gi)].map((m) => m[1]!.toLowerCase());
}

describe('every query on a journal table names the journal (Phase 9)', () => {
  const sources = files(SRC);

  it('reads the whole api', () => {
    expect(sources.length).toBeGreaterThan(50);
  });

  it('finds no statement on a journal table without journal_id', () => {
    const tenant = new Set<string>(TENANT_TABLES);
    const offences: string[] = [];
    let checked = 0;
    for (const path of sources) {
      const file = relative(SRC, path).replaceAll('\\', '/');
      for (const sql of sqlStrings(readFileSync(path, 'utf8'))) {
        const hits = tablesIn(sql).filter((t) => tenant.has(t));
        if (hits.length === 0) continue;
        checked++;
        if (sql.includes('journal_id')) continue;
        if (ALLOWED.some((a) => a.file === file && sql.includes(a.fragment))) continue;
        offences.push(`${file}: ${hits.join(', ')}: ${sql.replace(/\s+/g, ' ').trim().slice(0, 160)}`);
      }
    }
    expect(checked).toBeGreaterThan(300);
    expect(offences).toEqual([]);
  });

  it('catches a query that forgets the journal', () => {
    const bad = "const x = await db.query('SELECT * FROM submissions WHERE id = $1', [id]);";
    const good = "const x = await db.query('SELECT * FROM submissions WHERE id = $1 AND journal_id = $2', [id, j]);";
    const offending = (src: string) => sqlStrings(src).filter((s) => tablesIn(s).includes('submissions') && !s.includes('journal_id'));
    expect(offending(bad)).toHaveLength(1);
    expect(offending(good)).toHaveLength(0);
    expect(offending('const q = `UPDATE submissions SET stage = $2 WHERE id = $1`;')).toHaveLength(1);
  });
});
