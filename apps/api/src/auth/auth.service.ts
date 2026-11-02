import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import {
  isSelfRegistrable,
  type ApiEnv,
  type MeResponse,
  type profileUpdateSchema,
  type registerSchema,
} from '@jbi/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import type { RequestMeta } from '../common/request';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { mfaRequired, type PlatformAuthContext } from './auth-context';
import { JournalsService, type Journal } from '../tenancy/tenancy';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  hashToken,
  newToken,
  verifyPassword,
} from './crypto';
import { SessionsService } from './sessions.service';

type RegisterBody = z.output<typeof registerSchema>;

const EMAIL_TOKEN_HOURS = 24;
const RESET_TOKEN_HOURS = 1;

// Accept the code for the previous and next 30-second step, for clock drift.
authenticator.options = { window: 1 };

// Verified against when the email is unknown, so a failed login takes the same
// time whether or not the account exists.
let dummyHash: Promise<string> | undefined;

interface UserRow {
  id: string;
  email: string;
  given_name: string;
  family_name: string;
  orcid: string | null;
  password_hash: string | null;
  is_active: boolean;
  email_verified_at: Date | null;
  mfa_secret: string | null;
  mfa_enabled_at: Date | null;
  title: string | null;
  expertise: string | null;
  reviewing_interests: string[] | null;
  wants_review: boolean;
  wants_alerts: boolean;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly journals: JournalsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  // Registration is on a journal: the self-registered roles are held there.
  async register(journal: Journal, body: RegisterBody, meta: RequestMeta): Promise<{ userId: string; token: string }> {
    const refused = body.roles.filter((role) => !isSelfRegistrable(role));
    if (refused.length > 0) {
      await this.audit.record({
        journalId: journal.id,
        actorId: null,
        action: 'auth.register_refused',
        subjectType: 'email',
        subjectId: body.email,
        payload: { refused_roles: refused },
        meta,
      });
      throw new ForbiddenException(
        `These roles cannot be self-assigned: ${refused.join(', ')}. A Journal Manager grants them.`,
      );
    }

    const passwordHash = await hashPassword(body.password);

    const { userId, session, verifyToken } = await this.db.tx(async (q) => {
      await this.journals.assertCanAddMember(journal.id, null, q);
      const clash = await this.db.one<{ email: string; orcid: string }>(
        'SELECT email, orcid FROM users WHERE email = $1 OR orcid = $2',
        [body.email, body.orcid],
        q,
      );
      if (clash) {
        throw new ConflictException(
          clash.email === body.email
            ? 'An account with this email already exists'
            : 'An account with this ORCID iD already exists',
        );
      }

      const { rows } = await q.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, given_name, family_name, affiliation, country, orcid,
                            title, expertise, wants_review, wants_alerts)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [
          body.email,
          passwordHash,
          body.given_name,
          body.family_name,
          body.affiliation,
          body.country,
          body.orcid,
          body.title,
          body.expertise,
          body.wants_review,
          body.wants_alerts,
        ],
      );
      const id = rows[0]!.id;
      for (const role of new Set(body.roles)) {
        await q.query('INSERT INTO user_roles (journal_id, user_id, role) VALUES ($1, $2, $3)', [journal.id, id, role]);
      }
      const verify = await this.issueToken(id, 'email_verification', EMAIL_TOKEN_HOURS, q);
      const created = await this.sessions.create(id, meta, q);
      await this.audit.record(
        {
          journalId: journal.id,
          actorId: id,
          actorRole: 'author',
          action: 'auth.register',
          subjectType: 'user',
          subjectId: id,
          payload: { roles: [...new Set(body.roles)], wants_review: body.wants_review },
          meta,
        },
        q,
      );
      return { userId: id, session: created, verifyToken: verify };
    });

    await this.sendVerification(journal, body.email, body.given_name, verifyToken);
    return { userId, token: session.token };
  }

  // journalId: the journal signed in on, null on the platform's own domain.
  async login(email: string, password: string, meta: RequestMeta, journalId: string | null): Promise<{ token: string; userId: string }> {
    const user = await this.db.one<UserRow>('SELECT * FROM users WHERE email = $1', [email]);

    const ok = user?.password_hash
      ? await verifyPassword(user.password_hash, password)
      : await verifyPassword(await (dummyHash ??= hashPassword('not-a-real-password')), password);

    if (!user || !ok || !user.is_active) {
      await this.audit.record({
        journalId,
        actorId: null,
        action: 'auth.login_failed',
        subjectType: user ? 'user' : 'email',
        subjectId: user?.id ?? email,
        payload: { reason: !user ? 'unknown_email' : !ok ? 'bad_password' : 'inactive' },
        meta,
      });
      throw new UnauthorizedException('Email or password is incorrect');
    }

    const session = await this.sessions.create(user.id, meta);
    await this.audit.record({
      journalId,
      actorId: user.id,
      action: 'auth.login',
      subjectType: 'user',
      subjectId: user.id,
      payload: { session_id: session.id },
      meta,
    });
    return { token: session.token, userId: user.id };
  }

  async logout(auth: PlatformAuthContext): Promise<void> {
    await this.sessions.revoke(auth.session.id);
    await this.audit.record({
      journalId: auth.journalId,
      actorId: auth.user.id,
      action: 'auth.logout',
      subjectType: 'user',
      subjectId: auth.user.id,
      payload: { session_id: auth.session.id },
      meta: auth.meta,
    });
  }

  // The user as seen on one journal: roles there, plus platform_admin.
  async me(userId: string, sessionMfaVerified: boolean, journalId: string | null): Promise<MeResponse> {
    const user = await this.db.one<UserRow>('SELECT * FROM users WHERE id = $1', [userId]);
    if (!user) throw new UnauthorizedException();
    const roles = await this.sessions.rolesOf(userId, journalId);
    const journal = journalId ? await this.journals.byId(journalId) : null;
    return {
      id: user.id,
      email: user.email,
      given_name: user.given_name,
      family_name: user.family_name,
      orcid: user.orcid,
      email_verified: user.email_verified_at !== null,
      mfa_enabled: user.mfa_enabled_at !== null,
      mfa_verified: sessionMfaVerified,
      mfa_required: mfaRequired(roles),
      roles,
      title: user.title,
      expertise: user.expertise,
      reviewing_interests: user.reviewing_interests ?? [],
      wants_review: user.wants_review,
      wants_alerts: user.wants_alerts,
      journal: journal ? { slug: journal.slug, name: journal.name } : null,
      platform_admin: roles.some((r) => r.role === 'platform_admin'),
    };
  }

  // The account holder's own profile: title, expertise, reviewing interests
  // and the two opt-ins. Willingness to review is what puts someone in front
  // of editors searching for reviewers; it grants nothing.
  async updateProfile(auth: PlatformAuthContext, body: z.output<typeof profileUpdateSchema>): Promise<void> {
    const changes = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
    if (Object.keys(changes).length === 0) throw new BadRequestException('Nothing to change');
    await this.db.tx(async (q) => {
      const keys = Object.keys(changes);
      await q.query(
        `UPDATE users SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [auth.user.id, ...keys.map((k) => changes[k])],
      );
      await this.audit.record(
        {
          journalId: auth.journalId,
          actorId: auth.user.id,
          action: 'user.profile_updated',
          subjectType: 'user',
          subjectId: auth.user.id,
          payload: { fields: keys, wants_review: body.wants_review },
          meta: auth.meta,
        },
        q,
      );
    });
  }

  // ------------------------------------------------------------ email

  async verifyEmail(token: string, meta: RequestMeta, journalId: string | null): Promise<void> {
    const userId = await this.consumeToken(token, 'email_verification');
    await this.db.query(
      'UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1',
      [userId],
    );
    await this.audit.record({
      journalId,
      actorId: userId,
      action: 'auth.email_verified',
      subjectType: 'user',
      subjectId: userId,
      meta,
    });
  }

  async resendVerification(auth: PlatformAuthContext): Promise<void> {
    if (auth.user.email_verified_at) return;
    const token = await this.issueToken(auth.user.id, 'email_verification', EMAIL_TOKEN_HOURS);
    await this.audit.record({
      journalId: auth.journalId,
      actorId: auth.user.id,
      action: 'auth.email_verification_resent',
      subjectType: 'user',
      subjectId: auth.user.id,
      meta: auth.meta,
    });
    const via = auth.journalId ?? (await this.homeJournal(auth.user.id));
    if (!via) return;
    await this.sendVerification(await this.journals.byId(via), auth.user.email, auth.user.given_name, token);
  }

  private async sendVerification(journal: Journal, email: string, givenName: string, token: string): Promise<void> {
    await this.notify.email(journal.id, email, 'verify_email', {
      given_name: givenName,
      link: this.journals.link(journal, `/verify-email?token=${encodeURIComponent(token)}`),
    });
  }

  // --------------------------------------------------------- password reset

  // Always succeeds from the caller's point of view, so it cannot be used to
  // discover which emails have accounts.
  // The link goes to the journal it was asked for on. On the platform's own
  // domain, which has no templates of its own, through the user's first
  // journal.
  async requestPasswordReset(email: string, meta: RequestMeta, journalId: string | null): Promise<void> {
    const user = await this.db.one<UserRow>(
      'SELECT * FROM users WHERE email = $1 AND is_active',
      [email],
    );
    await this.audit.record({
      journalId,
      actorId: null,
      action: 'auth.password_reset_requested',
      subjectType: user ? 'user' : 'email',
      subjectId: user?.id ?? email,
      meta,
    });
    if (!user) return;

    const via = journalId ?? (await this.homeJournal(user.id));
    if (!via) return;
    await this.sendPasswordLink(via, user.id, 'password_reset', RESET_TOKEN_HOURS);
  }

  // The journal a user first held a role on, for mail asked for where there
  // is no journal.
  private async homeJournal(userId: string): Promise<string | null> {
    const row = await this.db.one<{ journal_id: string }>(
      `SELECT journal_id FROM user_roles WHERE user_id = $1 AND journal_id IS NOT NULL ORDER BY granted_at, id LIMIT 1`,
      [userId],
    );
    return row?.journal_id ?? null;
  }

  // A single-use reset link, returned rather than emailed: for an admin to pass
  // on by hand where no mail service is set up (SMTP_ENABLED=false, refused
  // in production).
  async passwordLink(journalId: string, userId: string, hours: number): Promise<string> {
    const token = await this.issueToken(userId, 'password_reset', hours);
    return this.journals.link(await this.journals.byId(journalId), `/reset-password?token=${encodeURIComponent(token)}`);
  }

  // A single-use link to choose a password: a reset, or the welcome message
  // for an account a Journal Manager created (72 hours). Call after the
  // user row is committed: the mail lookup runs outside any transaction.
  async sendPasswordLink(
    journalId: string,
    userId: string,
    template: 'password_reset' | 'account_created',
    hours: number,
  ): Promise<void> {
    const token = await this.issueToken(userId, 'password_reset', hours);
    const link = this.journals.link(await this.journals.byId(journalId), `/reset-password?token=${encodeURIComponent(token)}`);
    await this.notify.user(journalId, userId, template, () => ({ link }));
  }

  // Sets the new password and revokes every session the user has.
  async resetPassword(token: string, password: string, meta: RequestMeta, journalId: string | null): Promise<void> {
    const passwordHash = await hashPassword(password);
    await this.db.tx(async (q) => {
      const userId = await this.consumeToken(token, 'password_reset', q);
      // Using an emailed link proves the address, so it also verifies it.
      await q.query(
        'UPDATE users SET password_hash = $2, email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1',
        [userId, passwordHash],
      );
      await q.query(
        `UPDATE user_tokens SET used_at = now()
          WHERE user_id = $1 AND kind = 'password_reset' AND used_at IS NULL`,
        [userId],
      );
      const revoked = await this.sessions.revokeAllFor(userId, q);
      await this.audit.record(
        {
          journalId,
          actorId: userId,
          action: 'auth.password_reset',
          subjectType: 'user',
          subjectId: userId,
          payload: { sessions_revoked: revoked },
          meta,
        },
        q,
      );
    });
  }

  // ---------------------------------------------------------------- MFA

  async startMfaEnrolment(auth: PlatformAuthContext) {
    if (auth.user.mfa_enabled_at) throw new ConflictException('Two-factor authentication is already enabled');
    const secret = authenticator.generateSecret();
    await this.db.query('UPDATE users SET mfa_secret = $2 WHERE id = $1', [
      auth.user.id,
      encryptSecret(secret, this.env.MFA_ENCRYPTION_KEY),
    ]);
    const otpauthUrl = authenticator.keyuri(auth.user.email, await this.issuer(auth), secret);
    await this.audit.record({
      journalId: auth.journalId,
      actorId: auth.user.id,
      action: 'auth.mfa_enrolment_started',
      subjectType: 'user',
      subjectId: auth.user.id,
      meta: auth.meta,
    });
    return { secret, otpauth_url: otpauthUrl, qr_data_url: await QRCode.toDataURL(otpauthUrl) };
  }

  // The name an authenticator app shows: the journal's short code, or the
  // platform's domain.
  private async issuer(auth: PlatformAuthContext): Promise<string> {
    return auth.journalId ? (await this.journals.byId(auth.journalId)).short_code : this.env.PLATFORM_DOMAIN;
  }

  async enableMfa(auth: PlatformAuthContext, code: string): Promise<void> {
    if (auth.user.mfa_enabled_at) throw new ConflictException('Two-factor authentication is already enabled');
    await this.checkCode(auth, code, 'auth.mfa_enable_failed');
    await this.db.tx(async (q) => {
      await q.query('UPDATE users SET mfa_enabled_at = now() WHERE id = $1', [auth.user.id]);
      await this.sessions.markMfaVerified(auth.session.id, q);
      await this.audit.record(
        {
          journalId: auth.journalId,
          actorId: auth.user.id,
          action: 'auth.mfa_enabled',
          subjectType: 'user',
          subjectId: auth.user.id,
          meta: auth.meta,
        },
        q,
      );
    });
  }

  async verifyMfa(auth: PlatformAuthContext, code: string): Promise<void> {
    if (!auth.user.mfa_enabled_at) throw new ConflictException('Two-factor authentication is not set up');
    await this.checkCode(auth, code, 'auth.mfa_failed');
    await this.sessions.markMfaVerified(auth.session.id);
    await this.audit.record({
      journalId: auth.journalId,
      actorId: auth.user.id,
      action: 'auth.mfa_verified',
      subjectType: 'user',
      subjectId: auth.user.id,
      payload: { session_id: auth.session.id },
      meta: auth.meta,
    });
  }

  private async checkCode(auth: PlatformAuthContext, code: string, failureAction: string): Promise<void> {
    const row = await this.db.one<{ mfa_secret: string | null }>(
      'SELECT mfa_secret FROM users WHERE id = $1',
      [auth.user.id],
    );
    const valid =
      row?.mfa_secret !== null &&
      row?.mfa_secret !== undefined &&
      authenticator.check(code, decryptSecret(row.mfa_secret, this.env.MFA_ENCRYPTION_KEY));
    if (!valid) {
      await this.audit.record({
        journalId: auth.journalId,
        actorId: auth.user.id,
        action: failureAction,
        subjectType: 'user',
        subjectId: auth.user.id,
        meta: auth.meta,
      });
      throw new UnauthorizedException('That code is not valid');
    }
  }

  // ------------------------------------------------------------ sessions

  async revokeSession(auth: PlatformAuthContext, sessionId: string): Promise<void> {
    const owned = await this.db.one(
      'SELECT 1 FROM sessions WHERE id = $1 AND user_id = $2',
      [sessionId, auth.user.id],
    );
    if (!owned) throw new ForbiddenException('Not your session');
    await this.sessions.revoke(sessionId);
    await this.audit.record({
      journalId: auth.journalId,
      actorId: auth.user.id,
      action: 'auth.session_revoked',
      subjectType: 'user',
      subjectId: auth.user.id,
      payload: { session_id: sessionId },
      meta: auth.meta,
    });
  }

  // -------------------------------------------------------------- tokens

  private async issueToken(
    userId: string,
    kind: 'email_verification' | 'password_reset',
    hours: number,
    q: Queryable = this.db,
  ): Promise<string> {
    const token = newToken();
    await q.query(
      `INSERT INTO user_tokens (user_id, kind, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
      [userId, kind, hashToken(token), hours],
    );
    return token;
  }

  private async consumeToken(
    token: string,
    kind: 'email_verification' | 'password_reset',
    q: Queryable = this.db,
  ): Promise<string> {
    const { rows } = await q.query<{ user_id: string }>(
      `UPDATE user_tokens SET used_at = now()
        WHERE token_hash = $1 AND kind = $2 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [hashToken(token), kind],
    );
    if (!rows[0]) throw new UnauthorizedException('This link is invalid or has expired');
    return rows[0].user_id;
  }
}
