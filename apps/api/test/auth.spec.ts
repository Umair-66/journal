import { authenticator } from 'otplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SESSION_COOKIE } from '@jbi/shared';
import {
  auditActions,
  createTestApp,
  createUser,
  login,
  loginAs,
  PASSWORD,
  randomOrcid,
  sectionId,
  type TestApp,
  uniqueEmail,
} from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

function registration(overrides: Record<string, unknown> = {}) {
  return {
    email: uniqueEmail('reg'),
    password: PASSWORD,
    given_name: 'Ayesha',
    family_name: 'Khan',
    affiliation: 'University of Agriculture, Faisalabad',
    country: 'pk',
    orcid: randomOrcid(),
    ...overrides,
  };
}

function tokenFrom(link: string): string {
  return new URL(link).searchParams.get('token')!;
}

describe('registration', () => {
  it('creates an author, signs them in, emails a verification link and audits it', async () => {
    const agent = t.agent();
    const body = registration();
    const res = await agent.post('/auth/register').send(body).expect(201);

    expect(res.body.roles).toEqual([{ role: 'author', section_id: null }]);
    expect(res.body.email_verified).toBe(false);
    expect(res.headers['set-cookie']?.[0]).toMatch(new RegExp(`^${SESSION_COOKIE}=.+HttpOnly`));

    const me = await agent.get('/auth/me').expect(200);
    expect(me.body.email).toBe(body.email);
    expect(t.mail.lastLink(body.email)).toContain('/verify-email?token=');
    expect(await auditActions(t.db, res.body.id)).toContain('auth.register');
  });

  it('accepts reader alongside author', async () => {
    const res = await t
      .http()
      .post('/auth/register')
      .send(registration({ roles: ['author', 'reader'] }))
      .expect(201);
    expect(res.body.roles.map((r: { role: string }) => r.role).sort()).toEqual(['author', 'reader']);
  });

  it.each(['reviewer', 'section_editor', 'editor_in_chief', 'journal_manager', 'site_admin'])(
    'refuses self-registration as %s with 403',
    async (role) => {
      const body = registration({ roles: ['author', role] });
      await t.http().post('/auth/register').send(body).expect(403);
      const user = await t.db.one('SELECT 1 FROM users WHERE email = $1', [body.email]);
      expect(user).toBeUndefined();
      expect(await auditActions(t.db, body.email)).toContain('auth.register_refused');
    },
  );

  it('rejects an ORCID iD with a bad check digit', async () => {
    const res = await t
      .http()
      .post('/auth/register')
      .send(registration({ orcid: '0000-0002-1825-0098' }))
      .expect(400);
    expect(res.body.issues[0].path).toBe('orcid');
  });

  it('rejects a short password', async () => {
    await t.http().post('/auth/register').send(registration({ password: 'short' })).expect(400);
  });

  it('refuses a duplicate email or ORCID with 409', async () => {
    const first = registration();
    await t.http().post('/auth/register').send(first).expect(201);
    await t.http().post('/auth/register').send(registration({ email: first.email })).expect(409);
    await t.http().post('/auth/register').send(registration({ orcid: first.orcid })).expect(409);
  });
});

describe('email verification', () => {
  it('verifies with the emailed token, once', async () => {
    const agent = t.agent();
    const body = registration();
    const res = await agent.post('/auth/register').send(body).expect(201);
    const token = tokenFrom(t.mail.lastLink(body.email));

    await t.http().post('/auth/verify-email').send({ token }).expect(204);
    expect((await agent.get('/auth/me')).body.email_verified).toBe(true);
    await t.http().post('/auth/verify-email').send({ token }).expect(401);
    expect(await auditActions(t.db, res.body.id)).toContain('auth.email_verified');
  });

  it('rejects an expired token', async () => {
    const body = registration();
    await t.http().post('/auth/register').send(body).expect(201);
    const token = tokenFrom(t.mail.lastLink(body.email));
    await t.db.query(`UPDATE user_tokens SET expires_at = now() - interval '1 minute'`);
    await t.http().post('/auth/verify-email').send({ token }).expect(401);
  });
});

describe('login and logout', () => {
  it('rejects a wrong password with 401 and audits the failure', async () => {
    const user = await createUser(t.db);
    await t.http().post('/auth/login').send({ email: user.email, password: 'wrong-password-123' }).expect(401);
    expect(await auditActions(t.db, user.id)).toContain('auth.login_failed');
  });

  it('gives the same 401 for an unknown email', async () => {
    const res = await t
      .http()
      .post('/auth/login')
      .send({ email: uniqueEmail('nobody'), password: PASSWORD })
      .expect(401);
    expect(res.body.message).toBe('Email or password is incorrect');
  });

  it('refuses a deactivated account', async () => {
    const user = await createUser(t.db);
    await t.db.query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);
    await t.http().post('/auth/login').send({ email: user.email, password: PASSWORD }).expect(401);
  });

  it('logs in, then logout revokes the session', async () => {
    const user = await createUser(t.db);
    const agent = await login(t, user);
    await agent.get('/auth/me').expect(200);
    await agent.post('/auth/logout').expect(204);
    await agent.get('/auth/me').expect(401);
    expect(await auditActions(t.db, user.id)).toEqual(
      expect.arrayContaining(['auth.login', 'auth.logout']),
    );
  });

  it('answers 401 to an unauthenticated request', async () => {
    await t.http().get('/auth/me').expect(401);
  });
});

describe('sessions', () => {
  it('slides the expiry forward on use', async () => {
    const user = await createUser(t.db);
    const agent = await login(t, user);
    await t.db.query(
      `UPDATE sessions SET last_seen_at = now() - interval '2 days',
                           expires_at = now() + interval '1 day'
        WHERE user_id = $1`,
      [user.id],
    );
    await agent.get('/auth/me').expect(200);
    const row = await t.db.one<{ days: number }>(
      `SELECT extract(epoch FROM expires_at - now()) / 86400 AS days FROM sessions WHERE user_id = $1`,
      [user.id],
    );
    expect(Number(row!.days)).toBeGreaterThan(29.9);
  });

  it('rejects an expired session', async () => {
    const user = await createUser(t.db);
    const agent = await login(t, user);
    await t.db.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1`, [
      user.id,
    ]);
    await agent.get('/auth/me').expect(401);
  });

  it('lists and revokes the user’s own sessions', async () => {
    const user = await createUser(t.db);
    const laptop = await login(t, user);
    const phone = await login(t, user);
    const list = await laptop.get('/auth/sessions').expect(200);
    expect(list.body).toHaveLength(2);
    const other = list.body.find((s: { current: boolean }) => !s.current);
    await laptop.delete(`/auth/sessions/${other.id}`).expect(204);
    await phone.get('/auth/me').expect(401);
    await laptop.get('/auth/me').expect(200);
    expect(await auditActions(t.db, user.id)).toContain('auth.session_revoked');
  });

  it('refuses to revoke another user’s session with 403', async () => {
    const victim = await createUser(t.db);
    await login(t, victim);
    const victimSession = await t.db.one<{ id: string }>('SELECT id FROM sessions WHERE user_id = $1', [
      victim.id,
    ]);
    const { agent } = await loginAs(t);
    await agent.delete(`/auth/sessions/${victimSession!.id}`).expect(403);
  });
});

describe('password reset', () => {
  it('does not reveal whether an email has an account', async () => {
    const email = uniqueEmail('ghost');
    await t.http().post('/auth/password-reset/request').send({ email }).expect(202);
    expect(t.mail.to(email)).toHaveLength(0);
  });

  it('resets the password and revokes every existing session', async () => {
    const user = await createUser(t.db);
    const existing = await login(t, user);

    await t.http().post('/auth/password-reset/request').send({ email: user.email }).expect(202);
    const token = tokenFrom(t.mail.lastLink(user.email));
    const newPassword = 'a-brand-new-passphrase';
    await t.http().post('/auth/password-reset').send({ token, password: newPassword }).expect(204);

    await existing.get('/auth/me').expect(401);
    await t.http().post('/auth/login').send({ email: user.email, password: PASSWORD }).expect(401);
    await t.http().post('/auth/login').send({ email: user.email, password: newPassword }).expect(200);
    await t.http().post('/auth/password-reset').send({ token, password: newPassword }).expect(401);
    expect(await auditActions(t.db, user.id)).toEqual(
      expect.arrayContaining(['auth.password_reset_requested', 'auth.password_reset']),
    );
  });
});

describe('MFA for editorial roles', () => {
  // A route only a Journal Manager can reach.
  const guarded = '/admin/users?email=x';

  // Phase 5: with a password alone (a session not yet past MFA), nobody can
  // replace an enrolled authenticator with their own.
  it('refuses to re-enrol an account that already has MFA (409), leaving its secret as it was', async () => {
    const user = await createUser(t.db, { roles: ['editor_in_chief'], mfa: true });
    const agent = await login(t, user, { mfa: false });
    const before = await t.db.one<{ mfa_secret: string }>('SELECT mfa_secret FROM users WHERE id = $1', [user.id]);
    await agent.post('/auth/mfa/setup').expect(409);
    await agent.post('/auth/mfa/enable').send({ code: authenticator.generate(user.mfaSecret!) }).expect(409);
    const after = await t.db.one<{ mfa_secret: string }>('SELECT mfa_secret FROM users WHERE id = $1', [user.id]);
    expect(after!.mfa_secret).toBe(before!.mfa_secret);
    await agent.get(guarded).expect(403);
  });

  it('blocks an editor who has not enrolled with 403 until they enrol', async () => {
    const user = await createUser(t.db, { roles: ['journal_manager'], mfa: false });
    const agent = await login(t, user);

    const blocked = await agent.get(guarded).expect(403);
    expect(blocked.body.code).toBe('mfa_enrolment_required');

    const setup = await agent.post('/auth/mfa/setup').expect(200);
    expect(setup.body.otpauth_url).toMatch(/^otpauth:\/\/totp\/JBI:/);
    expect(setup.body.qr_data_url).toMatch(/^data:image\/png;base64,/);

    const stored = await t.db.one<{ mfa_secret: string }>('SELECT mfa_secret FROM users WHERE id = $1', [
      user.id,
    ]);
    expect(stored!.mfa_secret).not.toContain(setup.body.secret);

    await agent.post('/auth/mfa/enable').send({ code: '000000' }).expect(401);
    await agent
      .post('/auth/mfa/enable')
      .send({ code: authenticator.generate(setup.body.secret) })
      .expect(204);
    await agent.get(guarded).expect(200);
    expect(await auditActions(t.db, user.id)).toEqual(
      expect.arrayContaining(['auth.mfa_enrolment_started', 'auth.mfa_enable_failed', 'auth.mfa_enabled']),
    );
  });

  it('blocks an enrolled editor with 403 until a code is verified in this session', async () => {
    const user = await createUser(t.db, { roles: ['editor_in_chief'], mfa: true });
    const agent = await login(t, user, { mfa: false });

    const blocked = await agent.get('/auth/me').expect(200);
    expect(blocked.body.mfa_required).toBe(true);
    expect(blocked.body.mfa_verified).toBe(false);

    const refused = await agent.get('/admin/users?email=x').expect(403);
    expect(refused.body.code).toBe('mfa_verification_required');

    const res = await agent.post('/auth/mfa/verify').send({ code: '123456' }).expect(401);
    expect(res.body.message).toBe('That code is not valid');
    await agent
      .post('/auth/mfa/verify')
      .send({ code: authenticator.generate(user.mfaSecret!) })
      .expect(204);
    expect((await agent.get('/auth/me')).body.mfa_verified).toBe(true);
    expect(await auditActions(t.db, user.id)).toEqual(
      expect.arrayContaining(['auth.mfa_failed', 'auth.mfa_verified']),
    );
  });

  it('does not ask an author or reviewer for MFA', async () => {
    const { agent } = await loginAs(t, { roles: ['author', 'reviewer'] });
    const me = await agent.get('/auth/me').expect(200);
    expect(me.body.mfa_required).toBe(false);
  });
});

describe('role administration', () => {
  it('lets a Journal Manager grant and revoke a role, audited', async () => {
    const { agent } = await loginAs(t, { roles: ['journal_manager'] });
    const target = await createUser(t.db);

    await agent.post(`/admin/users/${target.id}/roles`).send({ role: 'reviewer', justification: 'Approved by the EiC for the review panel.' }).expect(204);
    await agent.post(`/admin/users/${target.id}/roles`).send({ role: 'reviewer', justification: 'Approved by the EiC for the review panel.' }).expect(409);
    const section = await sectionId(t.db);
    await agent
      .post(`/admin/users/${target.id}/roles`)
      .send({ role: 'section_editor', section_id: section, justification: 'Approved by the EiC for the review panel.' })
      .expect(204);
    await agent.delete(`/admin/users/${target.id}/roles`).send({ role: 'reviewer', justification: 'Approved by the EiC for the review panel.' }).expect(204);

    const actions = await auditActions(t.db, target.id);
    expect(actions.filter((a) => a === 'role.granted')).toHaveLength(2);
    expect(actions).toContain('role.revoked');
  });

  it('answers 403 when an author tries to grant a role', async () => {
    const { agent } = await loginAs(t, { roles: ['author'] });
    const target = await createUser(t.db);
    await agent.post(`/admin/users/${target.id}/roles`).send({ role: 'reviewer', justification: 'Approved by the EiC for the review panel.' }).expect(403);
  });

  it('answers 403 when a section editor tries to grant a role', async () => {
    const { agent } = await loginAs(t, {
      roles: [{ role: 'section_editor', section_id: await sectionId(t.db) }],
    });
    const target = await createUser(t.db);
    await agent.post(`/admin/users/${target.id}/roles`).send({ role: 'reviewer', justification: 'Approved by the EiC for the review panel.' }).expect(403);
  });

  it('answers 403 when a Journal Manager tries to grant site admin', async () => {
    const { agent } = await loginAs(t, { roles: ['journal_manager'] });
    const target = await createUser(t.db);
    await agent.post(`/admin/users/${target.id}/roles`).send({ role: 'site_admin', justification: 'Approved by the EiC for the review panel.' }).expect(403);
  });

  it('requires a justification for every role change', async () => {
    const { agent } = await loginAs(t, { roles: ['journal_manager'] });
    const target = await createUser(t.db);
    const res = await agent.post(`/admin/users/${target.id}/roles`).send({ role: 'reviewer' }).expect(400);
    expect(res.body.issues[0].path).toBe('justification');
  });

  it('requires a section for section editor, and only for section editor', async () => {
    const { agent } = await loginAs(t, { roles: ['journal_manager'] });
    const target = await createUser(t.db);
    await agent.post(`/admin/users/${target.id}/roles`).send({ role: 'section_editor', justification: 'Approved by the EiC for the review panel.' }).expect(400);
    await agent
      .post(`/admin/users/${target.id}/roles`)
      .send({ role: 'reviewer', section_id: await sectionId(t.db), justification: 'Approved by the EiC for the review panel.' })
      .expect(400);
  });
});

describe('sections', () => {
  it('lists the nine subject areas without a session', async () => {
    const res = await t.http().get('/sections').expect(200);
    // Other suites add sections of their own; theirs have "test" in the slug or start "oai-".
    const slugs = res.body.map((s: { slug: string }) => s.slug).filter((s: string) => !/test|^oai-/.test(s));
    expect(slugs).toEqual([
      'agricultural-plant-sciences',
      'molecular-biology-genetics',
      'biotechnology-bioengineering',
      'microbiology-infectious-diseases',
      'environmental-science-sustainability',
      'ai-bioinformatics-computational-biology',
      'biomedical-science-diagnostics',
      'public-health-surveillance',
      'integrative-translational-bioscience',
    ]);
  });
});

describe('cross-origin protection', () => {
  it('refuses a state-changing request from a foreign origin with 403', async () => {
    await t
      .http()
      .post('/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: uniqueEmail(), password: PASSWORD })
      .expect(403);
  });

  it('allows the web app origin', async () => {
    await t
      .http()
      .post('/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: uniqueEmail(), password: PASSWORD })
      .expect(401);
  });
});
