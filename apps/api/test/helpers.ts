import { randomBytes, randomInt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { authenticator } from 'otplib';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import type { RoleName } from '@jbi/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { encryptSecret, hashPassword } from '../src/auth/crypto';
import { parseApiEnv } from '../src/config';
import { Database } from '../src/db/database';
import { MAIL_TRANSPORT, type MailTransport } from '../src/mail/mailer.service';
import { OBJECT_STORAGE } from '../src/storage/storage.service';
import { MemoryStorage } from './memory-storage';
import { CROSSREF_CLIENT, PRESERVATION_CLIENT } from '../src/deposits/clients';
import { MockCrossrefClient, MockPreservationClient } from '../src/deposits/mock-clients';

export const PASSWORD = 'correct-horse-battery-staple';

// Records every message and renders it to raw RFC 822 the way nodemailer
// would send it, so tests can assert on real headers.
export class CapturingTransport implements MailTransport {
  readonly sent: { to: string; subject: string; text: string; raw: string }[] = [];

  async sendMail(message: Parameters<MailTransport['sendMail']>[0]) {
    const nodemailer = await import('nodemailer');
    const stream = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    const info = (await stream.sendMail(message)) as { message: Buffer; messageId: string };
    this.sent.push({
      to: String(message.to),
      subject: String(message.subject),
      text: String(message.text),
      raw: info.message.toString('utf8'),
    });
    return { messageId: info.messageId };
  }

  to(email: string) {
    return this.sent.filter((m) => m.to === email);
  }

  // The first URL in the most recent mail to this address.
  lastLink(email: string): string {
    const mail = this.to(email).at(-1);
    const link = mail?.text.match(/https?:\/\/\S+/)?.[0];
    if (!link) throw new Error(`No link in mail to ${email}`);
    return link;
  }
}

export interface TestApp {
  app: INestApplication;
  db: Database;
  mail: CapturingTransport;
  storage: MemoryStorage;
  crossref: MockCrossrefClient;
  preservation: MockPreservationClient;
  // JBI's journal id: requests from the test client (Host 127.0.0.1, a
  // platform host) resolve to JBI through DEFAULT_JOURNAL (Phase 9).
  jbi: string;
  http: () => TestAgent;
  agent: () => TestAgent;
  close: () => Promise<void>;
}

// overrides: further providers to replace (Phase 9: the Stripe client, the
// DNS resolver).
export async function createTestApp(overrides: [token: unknown, value: unknown][] = []): Promise<TestApp> {
  const mail = new CapturingTransport();
  const storage = new MemoryStorage();
  // Never a real deposit: Crossref and preservation are always the mocks.
  const crossref = new MockCrossrefClient();
  const preservation = new MockPreservationClient();
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MAIL_TRANSPORT)
    .useValue(mail)
    .overrideProvider(OBJECT_STORAGE)
    .useValue(storage)
    .overrideProvider(CROSSREF_CLIENT)
    .useValue(crossref)
    .overrideProvider(PRESERVATION_CLIENT)
    .useValue(preservation);
  for (const [token, value] of overrides) builder.overrideProvider(token as symbol).useValue(value);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app, parseApiEnv(process.env));
  // Listening on an ephemeral port lets supertest run requests concurrently.
  await app.listen(0, '127.0.0.1');
  const server = app.getHttpServer();
  const db = app.get(Database);
  const jbi = (await db.one<{ id: string }>(`SELECT id FROM journals WHERE slug = 'jbi'`))!.id;
  return {
    app,
    db,
    jbi,
    mail,
    storage,
    crossref,
    preservation,
    http: () => request(server) as unknown as TestAgent,
    agent: () => request.agent(server),
    close: () => app.close(),
  };
}

// ------------------------------------------------------------------ users

export interface TestUser {
  id: string;
  email: string;
  given_name: string;
  family_name: string;
  affiliation: string;
  orcid: string;
  mfaSecret: string | null;
}

let passwordHash: Promise<string> | undefined;

// A valid ORCID iD (correct check digit), unique per call.
export function randomOrcid(): string {
  const body = Array.from({ length: 15 }, () => randomInt(10)).join('');
  let total = 0;
  for (const char of body) total = (total + Number(char)) * 2;
  const result = (12 - (total % 11)) % 11;
  const digits = body + (result === 10 ? 'X' : String(result));
  return digits.match(/.{4}/g)!.join('-');
}

export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${randomBytes(5).toString('hex')}@example.org`;
}

export interface UserOptions {
  roles?: (RoleName | { role: 'section_editor'; section_id: number })[];
  verified?: boolean;
  mfa?: boolean;
  affiliation?: string;
  given_name?: string;
  family_name?: string;
  country?: string;
  reviewing_interests?: string[];
  email?: string;
  orcid?: string;
  // The journal the roles are held on, by slug (default jbi). platform_admin
  // is always held on none.
  journal?: string;
}

export async function createUser(db: Database, options: UserOptions = {}): Promise<TestUser> {
  const roles = options.roles ?? ['author'];
  const email = options.email ?? uniqueEmail();
  const orcid = options.orcid ?? randomOrcid();
  const affiliation = options.affiliation ?? `University ${randomBytes(3).toString('hex')}`;
  const given = options.given_name ?? 'Test';
  const family = options.family_name ?? `User${randomBytes(3).toString('hex')}`;
  const mfaSecret = options.mfa ? authenticator.generateSecret() : null;
  const key = process.env.MFA_ENCRYPTION_KEY!;

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, given_name, family_name, affiliation, country, orcid,
                        reviewing_interests, email_verified_at, mfa_secret, mfa_enabled_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      email,
      await (passwordHash ??= hashPassword(PASSWORD)),
      given,
      family,
      affiliation,
      options.country ?? 'PK',
      orcid,
      options.reviewing_interests ?? null,
      options.verified === false ? null : new Date(),
      mfaSecret ? encryptSecret(mfaSecret, key) : null,
      mfaSecret ? new Date() : null,
    ],
  );
  const id = rows[0]!.id;
  for (const grant of roles) {
    const role = typeof grant === 'string' ? grant : grant.role;
    const section = typeof grant === 'string' ? null : grant.section_id;
    await db.query(
      `INSERT INTO user_roles (journal_id, user_id, role, section_id)
       VALUES (CASE WHEN $2::role_name = 'platform_admin' THEN NULL ELSE (SELECT id FROM journals WHERE slug = $4) END, $1, $2::role_name, $3)`,
      [id, role, section, options.journal ?? 'jbi'],
    );
  }
  return { id, email, given_name: given, family_name: family, affiliation, orcid, mfaSecret };
}

// Signs in with a cookie-keeping agent and, for MFA users, verifies a code.
export async function login(t: TestApp, user: TestUser, { mfa = true } = {}): Promise<TestAgent> {
  const agent = t.agent();
  await agent.post('/auth/login').send({ email: user.email, password: PASSWORD }).expect(200);
  if (user.mfaSecret && mfa) {
    await agent
      .post('/auth/mfa/verify')
      .send({ code: authenticator.generate(user.mfaSecret) })
      .expect(204);
  }
  return agent;
}

export async function loginAs(t: TestApp, options: UserOptions = {}) {
  const needsMfa = (options.roles ?? []).some((r) =>
    ['platform_admin', 'site_admin', 'journal_manager', 'editor_in_chief', 'section_editor', 'copyeditor', 'layout_editor', 'proofreader'].includes(
      typeof r === 'string' ? r : r.role,
    ),
  );
  const user = await createUser(t.db, { mfa: needsMfa, ...options });
  return { user, agent: await login(t, user) };
}

export async function sectionId(db: Database, slug = 'molecular-biology-genetics'): Promise<number> {
  const row = await db.one<{ id: number }>(
    `SELECT id FROM sections WHERE slug = $1 AND journal_id = (SELECT id FROM journals WHERE slug = 'jbi')`,
    [slug],
  );
  return row!.id;
}

// A new draft's body. Every subject area lists sub-topics (R2) and a draft
// must name one of its area's, so this takes the first.
export async function draftBody(db: Database, section: number, articleType: string): Promise<{ section_id: number; article_type: string; subtopic: string }> {
  const row = await db.one<{ subtopics: string[] }>('SELECT subtopics FROM sections WHERE id = $1', [section]);
  return { section_id: section, article_type: articleType, subtopic: row!.subtopics[0]! };
}

export async function auditActions(db: Database, subjectId: string): Promise<string[]> {
  const { rows } = await db.query<{ action: string }>(
    'SELECT action FROM audit_events WHERE subject_id = $1 ORDER BY id',
    [subjectId],
  );
  return rows.map((r) => r.action);
}
