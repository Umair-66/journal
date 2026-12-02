// Cutover preflight (DELIVERY_PLAN 7): fails while any placeholder the
// journal launched with is still in the code, the environment or the
// database — the ISSN 0000-0000, the DOI prefix 10.XXXXX, "[Publisher …]",
// "[Street …]".
//
//   apps/api/node_modules/.bin/tsx scripts/preflight.ts          # exit 1 on any finding
//   apps/api/node_modules/.bin/tsx scripts/preflight.ts --warn   # report, exit 0 (CI until go-live)
//
// Code: the source the running site is built from (apps/*/src, apps/web
// app|components|lib, packages/shared/src), not tests, docs or migrations —
// migrations are history, and the database is checked directly. A source
// line may carry the comment `preflight-allow: <reason>` where the
// placeholder is part of the logic (a default, a detector), not content.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const ROOT = resolve(__dirname, '..');
export const PLACEHOLDERS = ['0000-0000', '10.XXXXX', '[Publisher', '[Street'] as const;
// Names that can never be a journal's real address (RFC 2606, RFC 6761).
export const RESERVED_DOMAIN = /(^|\.)(example|test|invalid|localhost)$/;
const SOURCE_DIRS = ['apps/api/src', 'apps/web/app', 'apps/web/components', 'apps/web/lib', 'packages/shared/src'];
const SKIP = /(\.test\.|\.spec\.|[\\/]scripts[\\/]demo-e2e\.ts$)/;

export interface Finding {
  where: 'code' | 'env' | 'database';
  location: string;
  placeholder: string;
}

export function scanText(text: string, location: string): Finding[] {
  const out: Finding[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.includes('preflight-allow:')) return;
    for (const p of PLACEHOLDERS) if (line.includes(p)) out.push({ where: 'code', location: `${location}:${i + 1}`, placeholder: p });
  });
  return out;
}

export function scanCode(root = ROOT): Finding[] {
  const out: Finding[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== 'node_modules' && name !== 'dist' && name !== '.next') walk(path);
      } else if (/\.(ts|tsx|mjs|js)$/.test(name) && !SKIP.test(path)) {
        out.push(...scanText(readFileSync(path, 'utf8'), relative(root, path).split('\\').join('/')));
      }
    }
  };
  for (const d of SOURCE_DIRS) walk(join(root, d));
  return out;
}

export function scanEnv(env: NodeJS.ProcessEnv): Finding[] {
  const out: Finding[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (!value || !/^[A-Z][A-Z0-9_]*$/.test(key)) continue;
    for (const p of PLACEHOLDERS) if (value.includes(p)) out.push({ where: 'env', location: key, placeholder: p });
  }
  return out;
}

export async function scanDatabase(url: string): Promise<Finding[]> {
  const { pg } = await import('../apps/api/src/scripts/deps');
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const out: Finding[] = [];
    const like = PLACEHOLDERS.map((p) => `%${p.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
    const sources: [string, string][] = [
      ['journal_settings', `SELECT key AS loc, value::text AS text FROM journal_settings`],
      ['site_pages', `SELECT slug AS loc, title || ' ' || body_markdown AS text FROM site_pages`],
      ['email_templates', `SELECT key AS loc, subject || ' ' || body AS text FROM email_templates`],
      ['articles.doi', `SELECT slug AS loc, doi AS text FROM articles WHERE doi IS NOT NULL`],
      ['issues.doi', `SELECT volume || '/' || number AS loc, doi AS text FROM issues WHERE doi IS NOT NULL`],
    ];
    for (const [table, sql] of sources) {
      const { rows } = await db.query<{ loc: string; text: string }>(`SELECT loc, text FROM (${sql}) s WHERE text LIKE ANY($1)`, [like]);
      for (const r of rows) for (const p of PLACEHOLDERS) if (r.text.includes(p)) out.push({ where: 'database', location: `${table}:${r.loc}`, placeholder: p });
    }
    // An open journal still on a reserved name (migration 020 seeds JBI on
    // jbi.example until its real domain is set): links, DOIs' resource URLs
    // and OAI identifiers would carry it.
    const { rows: domains } = await db.query<{ slug: string; domain: string }>(
      `SELECT slug, primary_domain AS domain FROM journals
        WHERE status IN ('trial', 'active') AND primary_domain ~ $1`,
      [RESERVED_DOMAIN.source],
    );
    for (const d of domains) out.push({ where: 'database', location: `journals.primary_domain:${d.slug}`, placeholder: d.domain });
    return out;
  } finally {
    await db.end();
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { warn: { type: 'boolean', default: false }, 'no-db': { type: 'boolean', default: false } } });
  // The root .env fills in anything the environment does not set (locally).
  if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
  const findings = [...scanCode(), ...scanEnv(process.env)];
  let dbNote = '';
  if (values['no-db'] || !process.env.DATABASE_URL) dbNote = 'database not checked (no DATABASE_URL or --no-db)';
  else {
    try {
      findings.push(...(await scanDatabase(process.env.DATABASE_URL)));
    } catch (error) {
      if (!values.warn) throw error;
      dbNote = `database not checked: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  for (const f of findings) console.log(`${values.warn ? 'warning' : 'error'}: ${f.where} ${f.location}: ${f.placeholder}`);
  if (dbNote) console.log(`note: ${dbNote}`);
  console.log(findings.length ? `${findings.length} placeholder(s) remain.` : 'No placeholders remain.');
  if (findings.length && !values.warn) process.exit(1);
}

if (typeof require !== 'undefined' && require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
