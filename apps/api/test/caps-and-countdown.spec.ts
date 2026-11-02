import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reviewed } from './fixtures';
import { createTestApp, createUser, type TestApp } from './helpers';
import { createArticle, createIssue } from './publishing-fixtures';

// Phase 3b: the in-house cap at acceptance, and the issue countdown job.

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

describe('in-house cap', () => {
  it('blocks accepting an in-house article that would take the year over 10%, until enough others are accepted', async () => {
    const w = await reviewed(t);
    await t.db.query('UPDATE submissions SET is_in_house = true WHERE id = $1', [w.id]);
    await w.editorAgent.put(`/editorial/submissions/${w.id}/similarity`).send({ total: 5, max_source: 1 }).expect(204);

    // Push this year to the edge: in-house at exactly 10% of accepted.
    const year = (await t.db.one<{ y: number }>(`SELECT extract(year FROM now() AT TIME ZONE 'Asia/Karachi')::int AS y`))!.y;
    const counts = (await t.db.one<{ a: number; h: number }>(
      `SELECT count(*)::int AS a, count(*) FILTER (WHERE is_in_house)::int AS h FROM submissions
        WHERE accepted_at IS NOT NULL AND extract(year FROM accepted_at AT TIME ZONE 'Asia/Karachi') = $1`,
      [year],
    ))!;
    const pad = Math.max(0, Math.ceil((counts.a - 10 * counts.h) / 9)); // in-house rows needed to reach ~10%
    const padded: string[] = [];
    for (let i = 0; i < pad; i++) padded.push((await createArticle(t.db, { inHouse: true, published: false })).submissionId);

    const refused = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'accept', letter_to_author: 'We are pleased to accept your manuscript.' })
      .expect(422);
    expect(refused.body.gate).toBe('in_house_cap');
    expect((await w.authorAgent.get(`/submissions/${w.id}`)).body.stage).toBe('under_review');

    // Other decisions are not affected by the cap.
    await t.db.query(`UPDATE submissions SET accepted_at = accepted_at - interval '2 years' WHERE id = ANY($1)`, [padded]);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'accept', letter_to_author: 'We are pleased to accept your manuscript.' })
      .expect(204);
  });
});

describe('issue countdown', () => {
  it('alerts at 6, 4 and 2 weeks for a short issue — once each — and stays quiet for a full one', async () => {
    const { IssueCountdownService } = await import('../src/jobs/issue-countdown.service');
    const countdown = t.app.get(IssueCountdownService);
    const eic = await createUser(t.db, { roles: ['editor_in_chief'], mfa: true });

    const now = new Date('2031-01-01T00:00:00Z');
    const short = await createIssue(t.db, { status: 'in_preparation', scheduledFor: '2031-02-01' }); // 31 days out
    const full = await createIssue(t.db, { status: 'in_preparation', scheduledFor: '2031-02-01' });
    for (let i = 0; i < 5; i++) await createArticle(t.db, { published: false, issueId: full.id });

    const label = (i: { volume: number }) => `Issue Vol. ${i.volume}, No. 1`;
    const alerts = () => t.mail.to(eic.email).filter((m) => m.subject.startsWith(label(short)));

    await countdown.run(t.jbi, now);
    expect(alerts().map((m) => m.subject)).toEqual([`${label(short)} (2026) is short: 0 of 5 research articles, 6 weeks to go`]);
    await countdown.run(t.jbi, now);
    expect(alerts()).toHaveLength(1);

    await countdown.run(t.jbi, new Date('2031-01-05T00:00:00Z')); // 27 days: 4 weeks
    await countdown.run(t.jbi, new Date('2031-01-20T00:00:00Z')); // 12 days: 2 weeks
    await countdown.run(t.jbi, new Date('2031-01-21T00:00:00Z'));
    expect(alerts().map((m) => m.subject.match(/(\d) weeks/)![1])).toEqual(['6', '4', '2']);

    const rows = await t.db.query<{ weeks_out: number }>('SELECT weeks_out FROM issue_alerts WHERE issue_id = $1 ORDER BY weeks_out DESC', [short.id]);
    expect(rows.rows.map((r) => r.weeks_out)).toEqual([6, 4, 2]);
    const fullRows = await t.db.query('SELECT 1 FROM issue_alerts WHERE issue_id = $1', [full.id]);
    expect(fullRows.rowCount).toBe(0);
    expect(t.mail.to(eic.email).some((m) => m.subject.includes(`Vol. ${full.volume}, No. 1`))).toBe(false);
  });
});
