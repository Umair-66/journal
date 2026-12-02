import { describe, expect, it } from 'vitest';
import type { ApiEnv } from '@jbi/shared';
import type { Database } from '../db/database';
import { fromAddress, MAIL_ATTEMPTS, MailerService, type MailTransport, transient } from './mailer.service';

// Phase 5, finding H-2: under load, mail was lost when the SMTP server did
// not greet. Connection failures are retried; refusals of the message are not.

const JOURNAL = '00000000-0000-4000-8000-000000000001';

function fakeDb(mailFrom: unknown = null) {
  const statements: { sql: string; params: unknown[] }[] = [];
  const db = {
    query: async (sql: string, params: unknown[] = []) => {
      statements.push({ sql, params });
      return { rows: [{ id: 'log-1', name: 'Journal of Bioscience Integration', mail_from: mailFrom }], rowCount: 1 };
    },
  } as unknown as Database;
  return { db, statements };
}

function transport(failures: unknown[]): MailTransport & { calls: number } {
  const t = {
    calls: 0,
    async sendMail() {
      t.calls++;
      const next = failures.shift();
      if (next) throw next;
      return { messageId: '<id@test>' };
    },
  };
  return t;
}

const env = { MAIL_FROM: 'noreply@jbi.example' } as ApiEnv;
const mail = { template: 'review_invitation', to: 'r@example.org', subject: 'Invitation', text: 'Body' };
const greeting = Object.assign(new Error('Greeting never received'), { code: 'ETIMEDOUT' });

describe('transient()', () => {
  it('retries connection failures and 4xx, not 5xx refusals', () => {
    expect(transient(greeting)).toBe(true);
    expect(transient(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBe(true);
    expect(transient(new Error('Greeting never received'))).toBe(true);
    expect(transient(Object.assign(new Error('try later'), { responseCode: 421 }))).toBe(true);
    expect(transient(Object.assign(new Error('no such user'), { responseCode: 550 }))).toBe(false);
    expect(transient(new Error('Invalid recipient'))).toBe(false);
  });
});

describe('MailerService.send', () => {
  it('delivers after transient failures, and records it as sent', async () => {
    const { db, statements } = fakeDb();
    const t = transport([greeting, greeting]);
    await new MailerService(env, t, db).send(JOURNAL, mail);
    expect(t.calls).toBe(3);
    expect(statements.at(-1)!.sql).toContain("status = 'sent'");
  });

  it(`gives up after ${MAIL_ATTEMPTS} attempts and records the failure`, async () => {
    const { db, statements } = fakeDb();
    const t = transport([greeting, greeting, greeting, greeting]);
    await new MailerService(env, t, db).send(JOURNAL, mail);
    expect(t.calls).toBe(MAIL_ATTEMPTS);
    expect(statements.at(-1)!.sql).toContain("status = 'failed'");
    expect(statements.at(-1)!.params).toContain('Greeting never received');
  });

  it('does not retry a message the server refuses', async () => {
    const { db, statements } = fakeDb();
    const t = transport([Object.assign(new Error('mailbox unavailable'), { responseCode: 550 })]);
    await new MailerService(env, t, db).send(JOURNAL, mail);
    expect(t.calls).toBe(1);
    expect(statements.at(-1)!.sql).toContain("status = 'failed'");
  });

  it('still sends from noreply with no Reply-To', async () => {
    const { db } = fakeDb();
    const seen: Record<string, unknown>[] = [];
    await new MailerService(env, { sendMail: async (m) => (seen.push(m as Record<string, unknown>), { messageId: 'x' }) }, db).send(JOURNAL, mail);
    expect(seen[0]).toMatchObject({ from: { address: 'noreply@jbi.example' } });
    expect(seen[0]).not.toHaveProperty('replyTo');
  });

  // Phase 9: each journal sends under its own name, from its own address
  // when it has one, and every log row names the journal.
  it('sends under the journal’s name, from its mail_from setting, and logs the journal', async () => {
    const { db, statements } = fakeDb('editor@plantpath.example');
    const seen: Record<string, unknown>[] = [];
    await new MailerService(env, { sendMail: async (m) => (seen.push(m as Record<string, unknown>), { messageId: 'x' }) }, db).send(JOURNAL, mail);
    expect(seen[0]).toMatchObject({ from: { name: 'Journal of Bioscience Integration', address: 'editor@plantpath.example' } });
    expect(statements[0]!.sql).toContain('journal_id');
    expect(statements[0]!.params[0]).toBe(JOURNAL);
    expect(statements.every((s) => s.sql.includes('journal_id'))).toBe(true);
  });

  it('falls back to MAIL_FROM for a missing or malformed setting', () => {
    expect(fromAddress(null, 'noreply@jbi.example')).toBe('noreply@jbi.example');
    expect(fromAddress('Someone <a@b.org>', 'noreply@jbi.example')).toBe('noreply@jbi.example');
    expect(fromAddress(42, 'noreply@jbi.example')).toBe('noreply@jbi.example');
    expect(fromAddress('desk@journal.example', 'noreply@jbi.example')).toBe('desk@journal.example');
  });
});
