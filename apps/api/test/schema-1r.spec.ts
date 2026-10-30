import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp } from './helpers';

// Migration 012 (Phase 1R.2): the additions exist, default safely, and the
// constraints hold.

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

async function columns(table: string): Promise<string[]> {
  const { rows } = await t.db.query<{ column_name: string }>(
    'SELECT column_name FROM information_schema.columns WHERE table_name = $1',
    [table],
  );
  return rows.map((r) => r.column_name);
}

describe('migration 012', () => {
  it('adds the user, submission, review and article columns', async () => {
    expect(await columns('users')).toEqual(expect.arrayContaining(['title', 'expertise', 'wants_review', 'wants_alerts']));
    expect(await columns('sections')).toContain('subtopics');
    expect(await columns('submissions')).toEqual(
      expect.arrayContaining(['handling_editor_id', 'cover_letter', 'checklist', 'withdrawn_at', 'subtopic']),
    );
    expect(await columns('review_assignments')).toContain('attachment_file_id');
    expect(await columns('articles')).toEqual(expect.arrayContaining(['suspended_at', 'entered_manually']));
    for (const table of ['submission_notes', 'board_members', 'announcements', 'contact_messages']) {
      expect(await columns(table)).not.toEqual([]);
    }
  });

  it('extends the stage and file-kind enums', async () => {
    const values = async (type: string) =>
      (await t.db.query<{ v: string }>(`SELECT unnest(enum_range(NULL::${type}))::text AS v`)).rows.map((r) => r.v);
    const stages = await values('submission_stage');
    expect(stages.indexOf('with_editor')).toBe(stages.indexOf('submitted') + 1);
    expect(await values('file_kind')).toEqual(
      expect.arrayContaining(['cover_letter', 'revised_tracked', 'revised_clean', 'review_attachment', 'article_pdf']),
    );
  });

  it('leaves the sections and article types alone (R2, R7 unanswered)', async () => {
    const sections = await t.db.one<{ n: number }>('SELECT count(*)::int AS n FROM sections WHERE slug IN ($1, $2)', [
      'crop-genetics-genomics',
      'horticulture-postharvest',
    ]);
    expect(sections!.n).toBe(2);
    const types = await t.db.query('SELECT unnest(enum_range(NULL::article_type))');
    expect(types.rows).toHaveLength(5);
  });

  it('seeds the site settings, double-blind by default, with placeholders for what is undecided', async () => {
    const { rows } = await t.db.query<{ key: string; value: unknown }>(
      `SELECT key, value FROM journal_settings
        WHERE key IN ('submissions_open', 'show_fees_page', 'site_notice', 'review_model', 'publishing_model', 'publication_frequency')`,
    );
    const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    expect(s).toMatchObject({ submissions_open: true, show_fees_page: true, site_notice: '', review_model: 'double_blind' });
    expect(String(s.publishing_model)).toMatch(/^\[/);
    expect(String(s.publication_frequency)).toMatch(/^\[/);
  });

  it('hides a new board member until someone shows them, and checks the ORCID format', async () => {
    const row = await t.db.one<{ visible: boolean }>(
      `INSERT INTO board_members (role_group, name) VALUES ('Editor-in-Chief', 'Dr A') RETURNING visible`,
    );
    expect(row!.visible).toBe(false);
    await expect(
      t.db.query(`INSERT INTO board_members (role_group, name, orcid) VALUES ('Editor-in-Chief', 'Dr B', 'not-an-orcid')`),
    ).rejects.toThrow(/board_orcid_format/);
  });

  it('refuses a manually entered article without a peer-review note', async () => {
    const admin = await createUser(t.db);
    const s = await t.db.one<{ id: string }>(
      `INSERT INTO submissions (section_id, article_type, title, abstract, submitter_id)
       VALUES ((SELECT min(id) FROM sections), 'research_article', 'T', 'A', $1) RETURNING id`,
      [admin.id],
    );
    await expect(
      t.db.query(`INSERT INTO articles (submission_id, slug, entered_manually) VALUES ($1, 'pending-x', true)`, [s!.id]),
    ).rejects.toThrow(/manual_entry_has_note/);
  });
});
