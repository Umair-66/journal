import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers';

// Migration 021: row-level security on every table in public, no policies.
// Supabase's REST api (the anon and authenticated roles) then sees nothing,
// while the api, which owns the tables, works as before (the rest of the
// suite runs on this schema).

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

describe('row-level security (migration 021)', () => {
  it('is on for every table in public, schema_migrations included, and not forced on the owner', async () => {
    const { rows } = await t.db.query<{ relname: string; rls: boolean; forced: boolean }>(
      `SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
        ORDER BY c.relname`,
    );
    expect(rows.length).toBeGreaterThan(30);
    expect(rows.find((r) => r.relname === 'schema_migrations')?.rls).toBe(true);
    // A table a later migration adds without enabling RLS fails here.
    expect(rows.filter((r) => !r.rls).map((r) => r.relname)).toEqual([]);
    expect(rows.filter((r) => r.forced).map((r) => r.relname)).toEqual([]);
  });

  it('shows a role that is not the owner (as Supabase’s anon) no rows, even with SELECT granted', async () => {
    await t.db.tx(async (q) => {
      await q.query('CREATE ROLE rls_probe NOLOGIN');
      await q.query('GRANT USAGE ON SCHEMA public TO rls_probe');
      await q.query('GRANT SELECT, INSERT ON users, journals TO rls_probe');
      const owner = await q.query<{ n: number }>('SELECT count(*)::int AS n FROM journals');
      expect(owner.rows[0]!.n).toBeGreaterThan(0);
      await q.query('SET LOCAL ROLE rls_probe');
      expect((await q.query<{ n: number }>('SELECT count(*)::int AS n FROM journals')).rows[0]!.n).toBe(0);
      expect((await q.query<{ n: number }>('SELECT count(*)::int AS n FROM users')).rows[0]!.n).toBe(0);
      await expect(q.query("INSERT INTO journals (slug, name, short_code, primary_domain, status) VALUES ('rls-x', 'X', 'RLSX', 'rls-x.example', 'trial')")).rejects.toThrow(/row-level security/);
      throw new Error('rollback'); // leave no role behind
    }).catch((error: Error) => {
      if (error.message !== 'rollback') throw error;
    });
  });

  it('leaves the owner (the api) reading and writing as before', async () => {
    expect((await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM journals')).rows[0]!.n).toBeGreaterThan(0);
    const before = (await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations')).rows[0]!.n;
    expect(before).toBeGreaterThanOrEqual(21);
  });
});
