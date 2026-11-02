import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ARTICLE_TYPE_LABELS, ARTICLE_TYPES, RECOMMENDATIONS, REVIEW_SCORES, reviewReportSchema } from '@jbi/shared';
import { createTestApp, createUser, type TestApp } from './helpers';

// Migrations 013–015 (Phase 1R.1–1R.2): the answers to R1–R9 (D-277) in the
// schema.

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

// The prototype's nine subject areas, read from its source so the copy in
// migration 015 is checked against the original, not against itself.
function prototypeAreas(): [string, string[]][] {
  const src = readFileSync(resolve(__dirname, '../../../reference/jbi-prototype/apps/web/lib/constants.ts'), 'utf8');
  const literal = /export const AREAS[^=]*=\s*(\[[\s\S]*?\n\]);/.exec(src)![1]!;
  return JSON.parse(literal.replace(/'/g, '"').replace(/,(\s*\])/g, '$1')) as [string, string[]][];
}

describe('subject areas (R2, migration 015)', () => {
  it('replaces the seven sections with the prototype’s nine, each with its sub-topics in order', async () => {
    const { rows } = await t.db.query<{ slug: string; title: string; subtopics: string[]; accepts_submissions: boolean }>(
      // Other suites add sections of their own, with "test" in the slug or starting "oai-".
      `SELECT slug, title, subtopics, accepts_submissions FROM sections WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') AND slug NOT LIKE '%test%' AND slug NOT LIKE 'oai-%' ORDER BY sort_order, id`,
    );
    expect(rows.map((r) => [r.title, r.subtopics])).toEqual(prototypeAreas());
    expect(rows.every((r) => r.accepts_submissions)).toBe(true);
    expect(rows.map((r) => r.subtopics.length)).toEqual([8, 8, 8, 8, 8, 8, 8, 8, 6]);
  });

  it('keeps none of the seven old sections', async () => {
    const old = await t.db.one<{ n: number }>(
      `SELECT count(*)::int AS n FROM sections WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') AND slug IN
        ('crop-genetics-genomics', 'plant-breeding-germplasm', 'crop-physiology-stress', 'plant-nutrition-soil',
         'agricultural-biotechnology', 'plant-protection', 'horticulture-postharvest')`,
    );
    expect(old!.n).toBe(0);
  });
});

describe('article types (R7, migrations 014–015)', () => {
  it('has the prototype’s ten, in the enum and in the shared mirror', async () => {
    const { rows } = await t.db.query<{ v: string }>('SELECT unnest(enum_range(NULL::article_type))::text AS v');
    expect(rows.map((r) => r.v)).toEqual([...ARTICLE_TYPES]);
    expect(ARTICLE_TYPES).toHaveLength(10);
  });

  it('labels and orders them as the prototype does, with its descriptions', async () => {
    const { rows } = await t.db.query<{ article_type: string; label: string; notes: string; abstract_words: number }>(
      `SELECT article_type, label, notes, abstract_words FROM article_type_settings WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') ORDER BY sort_order`,
    );
    expect(rows.map((r) => r.label)).toEqual([
      'Original Research Article',
      'Review Article',
      'Systematic Review and Meta-Analysis',
      'Short Communication',
      'Brief Report',
      'Methods and Technical Report',
      'Data and Protocol Article',
      'Perspective and Commentary',
      'Case Report and Case Series',
      'Editorial',
    ]);
    for (const r of rows) {
      expect(ARTICLE_TYPE_LABELS[r.article_type as keyof typeof ARTICLE_TYPE_LABELS]).toBe(r.label);
      expect(r.notes.length).toBeGreaterThan(20);
      expect(r.abstract_words).toBeGreaterThan(0);
    }
    expect(rows.find((r) => r.article_type === 'case_report')!.notes).toMatch(/consent/);
  });

  it('accepts a submission of a new type', async () => {
    const author = await createUser(t.db);
    const row = await t.db.one<{ article_type: string }>(
      `INSERT INTO submissions (journal_id, section_id, article_type, title, abstract, submitter_id)
       VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), (SELECT min(id) FROM sections WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi')), 'case_report', 'T', 'A', $1) RETURNING article_type`,
      [author.id],
    );
    expect(row!.article_type).toBe('case_report');
  });
});

describe('site settings (R3, R4, R6, migration 015)', () => {
  it('defaults to single-anonymised review, publishing model and fees to be confirmed', async () => {
    const { rows } = await t.db.query<{ key: string; value: unknown }>(
      `SELECT key, value FROM journal_settings WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') AND key IN ('review_model', 'publishing_model', 'fees_status')`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.key, r.value]))).toEqual({
      review_model: 'single_anonymised',
      publishing_model: 'tbc',
      fees_status: 'tbc',
    });
  });
});

describe('review model fallback', () => {
  it('asks for the nine checklist items under single-anonymised review, and falls back to double-blind on an unknown value', async () => {
    const keys = async () => (await t.http().get('/public/checklist').expect(200)).body.map((i: { key: string }) => i.key);
    expect(await keys()).toHaveLength(9);
    await t.db.query(`UPDATE journal_settings SET value = '"triple_blind"' WHERE key = 'review_model'`);
    try {
      expect(await keys()).toContain('anonymised');
    } finally {
      await t.db.query(`UPDATE journal_settings SET value = '"single_anonymised"' WHERE key = 'review_model'`);
    }
  });
});

describe('articles.licence (R5, migration 015)', () => {
  it('is empty unless set', async () => {
    const row = await t.db.one<{ d: string }>(
      `SELECT column_default AS d FROM information_schema.columns WHERE table_name = 'articles' AND column_name = 'licence'`,
    );
    expect(row!.d).toMatch(/^''/);
  });
});

describe('reference prefix (R1, migration 013)', () => {
  it('accepts JBI- and the AGR- references already issued, and nothing else', async () => {
    const author = await createUser(t.db);
    const insert = (reference: string) =>
      t.db.query(
        `INSERT INTO submissions (journal_id, reference, section_id, article_type, title, abstract, submitter_id, stage)
         VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, (SELECT min(id) FROM sections WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi')), 'research_article', 'T', 'A', $2, 'submitted')`,
        [reference, author.id],
      );
    await insert('JBI-2098-0001');
    await insert('AGR-2098-0002');
    await expect(insert('XYZ-2098-0003')).rejects.toThrow(/reference_format/);
  });
});

describe('review form (R9)', () => {
  it('keeps the five scored fields and the four-way recommendation alongside them', () => {
    expect(Object.keys(REVIEW_SCORES)).toEqual(['originality', 'design_soundness', 'statistics', 'conclusions', 'clarity']);
    expect([...RECOMMENDATIONS]).toEqual(['accept', 'minor_revision', 'major_revision', 'reject']);
    const base = { originality: 4, design_soundness: 4, statistics: 3, conclusions: 4, clarity: 5, author_comments: 'A sound study, clearly reported.', conflict_declared: false };
    expect(reviewReportSchema.safeParse({ ...base, recommendation: 'minor_revision' }).success).toBe(true);
    expect(reviewReportSchema.safeParse({ ...base, recommendation: 'desk_reject' }).success).toBe(false);
    const { originality: _drop, ...noScore } = base;
    expect(reviewReportSchema.safeParse({ ...noScore, recommendation: 'accept' }).success).toBe(false);
  });

  it('stores the recommendation in the database enum with the same four values', async () => {
    const { rows } = await t.db.query<{ v: string }>('SELECT unnest(enum_range(NULL::recommendation))::text AS v');
    expect(rows.map((r) => r.v)).toEqual([...RECOMMENDATIONS]);
  });
});
