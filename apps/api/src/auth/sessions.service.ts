import { Inject, Injectable } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { SESSION_COOKIE, SESSION_TTL_DAYS, type ApiEnv, type RoleName } from '@jbi/shared';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import type { RequestMeta } from '../common/request';
import type { AuthUser, PlatformAuthContext, RoleGrant } from './auth-context';
import { hashToken, newToken } from './crypto';

const TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
// Sliding expiry is written at most this often per session, not every request.
const SLIDE_INTERVAL_MS = 60 * 1000;

interface SessionRow extends AuthUser {
  session_id: string;
  last_seen_at: Date;
  mfa_verified_at: Date | null;
}

@Injectable()
export class SessionsService {
  constructor(
    private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async create(
    userId: string,
    meta: RequestMeta,
    q: Queryable = this.db,
  ): Promise<{ id: string; token: string }> {
    const token = newToken();
    const { rows } = await q.query<{ id: string }>(
      `INSERT INTO sessions (user_id, token_hash, expires_at, ip_address, user_agent)
       VALUES ($1, $2, now() + make_interval(days => $3), $4, $5) RETURNING id`,
      [userId, hashToken(token), SESSION_TTL_DAYS, meta.ip, meta.userAgent],
    );
    return { id: rows[0]!.id, token };
  }

  // Resolves a cookie token to an active session on an active user, sliding
  // its expiry forward. Returns null for anything unusable.
  // The roles loaded are those on journalId, plus platform_admin.
  async resolve(token: string, meta: RequestMeta, journalId: string | null): Promise<PlatformAuthContext | null> {
    const row = await this.db.one<SessionRow>(
      `SELECT s.id AS session_id, s.last_seen_at, s.mfa_verified_at,
              u.id, u.email, u.given_name, u.family_name, u.orcid,
              u.email_verified_at, u.mfa_enabled_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > now()
          AND u.is_active`,
      [hashToken(token)],
    );
    if (!row) return null;

    if (Date.now() - row.last_seen_at.getTime() > SLIDE_INTERVAL_MS) {
      await this.db.query(
        `UPDATE sessions SET last_seen_at = now(),
                expires_at = now() + make_interval(days => $2)
          WHERE id = $1`,
        [row.session_id, SESSION_TTL_DAYS],
      );
    }

    return {
      user: {
        id: row.id,
        email: row.email,
        given_name: row.given_name,
        family_name: row.family_name,
        orcid: row.orcid,
        email_verified_at: row.email_verified_at,
        mfa_enabled_at: row.mfa_enabled_at,
      },
      roles: await this.rolesOf(row.id, journalId),
      session: { id: row.session_id, mfa_verified_at: row.mfa_verified_at },
      meta,
      journalId,
    };
  }

  // A user's roles on one journal, plus platform_admin, which is held on
  // none. journalId null: platform_admin only.
  async rolesOf(userId: string, journalId: string | null, q: Queryable = this.db): Promise<RoleGrant[]> {
    const { rows } = await q.query<{ role: RoleName; section_id: number | null }>(
      `SELECT role, section_id FROM user_roles
        WHERE user_id = $1 AND (journal_id = $2 OR (journal_id IS NULL AND role = 'platform_admin'))
        ORDER BY role, section_id`,
      [userId, journalId],
    );
    return rows;
  }

  async markMfaVerified(sessionId: string, q: Queryable = this.db): Promise<void> {
    await q.query('UPDATE sessions SET mfa_verified_at = now() WHERE id = $1', [sessionId]);
  }

  async revoke(sessionId: string, q: Queryable = this.db): Promise<void> {
    await q.query(
      'UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
      [sessionId],
    );
  }

  async revokeAllFor(userId: string, q: Queryable = this.db): Promise<number> {
    const result = await q.query(
      'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId],
    );
    return result.rowCount ?? 0;
  }

  async listActive(userId: string) {
    const { rows } = await this.db.query<{
      id: string;
      created_at: Date;
      last_seen_at: Date;
      ip_address: string | null;
      user_agent: string | null;
    }>(
      `SELECT id, created_at, last_seen_at, ip_address::text, user_agent
         FROM sessions
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
        ORDER BY last_seen_at DESC`,
      [userId],
    );
    return rows;
  }

  // SameSite from COOKIE_SAMESITE (Lax by default: the browser reaches the
  // api through each journal's own domain). SameSite=None is only valid
  // with Secure, so it always gets it. COOKIE_DOMAIN applies only to hosts
  // under it: a journal's own domain always gets a host-only cookie.
  cookieOptions(host?: string): CookieOptions {
    const sameSite = this.env.COOKIE_SAMESITE;
    const parent = this.env.COOKIE_DOMAIN?.replace(/^\./, '').toLowerCase();
    const h = host?.toLowerCase();
    const under = parent !== undefined && h !== undefined && (h === parent || h.endsWith(`.${parent}`));
    return {
      httpOnly: true,
      secure: this.env.NODE_ENV === 'production' || sameSite === 'none',
      sameSite,
      path: '/',
      maxAge: TTL_MS,
      ...(under ? { domain: parent } : {}),
    };
  }

  setCookie(res: Response, token: string): void {
    res.cookie(SESSION_COOKIE, token, this.cookieOptions(res.req?.hostname));
  }

  clearCookie(res: Response): void {
    const { maxAge: _maxAge, ...options } = this.cookieOptions(res.req?.hostname);
    res.clearCookie(SESSION_COOKIE, options);
  }
}
