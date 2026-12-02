import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { createTestApp, loginAs, type TestApp } from './helpers';
import { createArticle } from './publishing-fixtures';

// R5 (Phase 1R.2): the licence is a per-article field, empty until an admin
// sets it, shown wherever it is set and left out wherever it is not.

const WHY = 'Licence recorded for the Phase 1R tests.';

let t: TestApp;
let admin: TestAgent;
beforeAll(async () => {
  t = await createTestApp();
  admin = (await loginAs(t, { roles: ['journal_manager'] })).agent;
});
afterAll(async () => {
  await t.close();
});

const licenceOf = async (id: string) => (await t.db.one<{ licence: string }>('SELECT licence FROM articles WHERE id = $1', [id]))!.licence;

describe('PUT /admin/articles/:id/licence', () => {
  it('sets an empty licence, audited with before and after', async () => {
    const a = await createArticle(t.db, { licence: '', published: false });
    expect(await licenceOf(a.id)).toBe('');
    await admin.put(`/admin/articles/${a.id}/licence`).send({ licence: 'CC BY 4.0', justification: WHY }).expect(204);
    expect(await licenceOf(a.id)).toBe('CC BY 4.0');
    const event = await t.db.one<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM audit_events WHERE action = 'admin.article_licence_set' AND subject_id = $1 ORDER BY id DESC LIMIT 1`,
      [a.id],
    );
    expect(event!.payload).toMatchObject({ before: '', after: 'CC BY 4.0', justification: WHY });
    // Before publication it may still change, or be cleared.
    await admin.put(`/admin/articles/${a.id}/licence`).send({ licence: '', justification: WHY }).expect(204);
    expect(await licenceOf(a.id)).toBe('');
  });

  it('fills in a published article’s missing licence, but never changes one it was published under (409)', async () => {
    const empty = await createArticle(t.db, { licence: '' });
    await admin.put(`/admin/articles/${empty.id}/licence`).send({ licence: 'CC BY-NC 4.0', justification: WHY }).expect(204);
    const set = await createArticle(t.db, { licence: 'CC BY 4.0' });
    await admin.put(`/admin/articles/${set.id}/licence`).send({ licence: 'All rights reserved', justification: WHY }).expect(409);
    await admin.put(`/admin/articles/${set.id}/licence`).send({ licence: '', justification: WHY }).expect(409);
    await admin.put(`/admin/articles/${set.id}/licence`).send({ licence: 'CC BY 4.0', justification: WHY }).expect(204);
    expect(await licenceOf(set.id)).toBe('CC BY 4.0');
  });

  it('needs a justification (400) and an article that exists (404)', async () => {
    const a = await createArticle(t.db, { licence: '' });
    await admin.put(`/admin/articles/${a.id}/licence`).send({ licence: 'CC BY 4.0' }).expect(400);
    await admin.put('/admin/articles/7f0e3c1a-4b2d-4e8f-9a6b-1c2d3e4f5a6b/licence').send({ licence: 'CC BY 4.0', justification: WHY }).expect(404);
  });

  it('answers 403 to anyone but site admins and Journal Managers', async () => {
    const a = await createArticle(t.db, { licence: '' });
    for (const roles of [['editor_in_chief'], ['author'], ['reviewer']] as const) {
      const { agent } = await loginAs(t, { roles: [...roles] });
      await agent.put(`/admin/articles/${a.id}/licence`).send({ licence: 'CC BY 4.0', justification: WHY }).expect(403);
    }
    expect(await licenceOf(a.id)).toBe('');
  });
});

describe('where the licence appears', () => {
  it('serves an unlicensed article with an empty licence, and OAI-PMH gives it no dc:rights', async () => {
    const a = await createArticle(t.db, { licence: '' });
    const res = await t.http().get(`/public/articles/${a.slug}`).expect(200);
    expect(res.body.licence).toBe('');
    const oai = await t.http().get('/oai').query({ verb: 'GetRecord', metadataPrefix: 'oai_dc', identifier: `oai:jbi.example:${a.slug}` }).expect(200);
    expect(oai.text).toContain('<dc:title>');
    expect(oai.text).not.toContain('dc:rights');
  });

  it('gives a CC BY article its licence URL in OAI-PMH', async () => {
    const a = await createArticle(t.db, { licence: 'CC BY 4.0' });
    const oai = await t.http().get('/oai').query({ verb: 'GetRecord', metadataPrefix: 'oai_dc', identifier: `oai:jbi.example:${a.slug}` }).expect(200);
    expect(oai.text).toContain('<dc:rights>https://creativecommons.org/licenses/by/4.0/</dc:rights>');
  });
});
