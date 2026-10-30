import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Delete,
  Query,
} from '@nestjs/common';
import {
  adminCreateUserSchema,
  adminMergeSchema,
  adminProfileSchema,
  adminRoleSchema,
  adminUserSearchSchema,
  justified,
  ROLE_ADMIN_ROLES,
  type ApiEnv,
  type RoleName,
} from '@agriome/shared';
import type { z } from 'zod';
import { type AuthContext, hasRole } from '../auth/auth-context';
import { AuthService } from '../auth/auth.service';
import { Auth, Roles } from '../auth/decorators';
import { SessionsService } from '../auth/sessions.service';
import { ZodPipe } from '../common/zod.pipe';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { AdminAudit } from './admin-audit';

const uuid = new ParseUUIDPipe({ version: '4' });
const PAGE_SIZE = 50;

// Account-creation links last longer than a reset: the person may not be
// expecting the email.
const ACCOUNT_LINK_HOURS = 72;
const RESET_LINK_HOURS = 1;
// A link the admin hands over themselves needs time to reach the person.
const MANUAL_LINK_HOURS = 24;

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly db: Database,
    private readonly log: AdminAudit,
    private readonly sessions: SessionsService,
    private readonly auth: AuthService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async list(params: z.output<typeof adminUserSearchSchema>) {
    const { rows } = await this.db.query(
      `SELECT u.id, u.email, u.given_name, u.family_name, u.affiliation, u.country, u.orcid,
              u.is_active, u.suspended_at, u.merged_into_id, u.board_listed_at, u.created_at,
              coalesce(json_agg(json_build_object('role', r.role, 'section_id', r.section_id))
                       FILTER (WHERE r.id IS NOT NULL), '[]') AS roles
         FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
        WHERE ($1::text IS NULL OR u.email ILIKE '%' || $1 || '%'
               OR (u.given_name || ' ' || u.family_name) ILIKE '%' || $1 || '%' OR u.orcid = $1)
          AND ($2::role_name IS NULL OR EXISTS (SELECT 1 FROM user_roles x WHERE x.user_id = u.id AND x.role = $2))
          AND ($3::text IS NULL
               OR ($3 = 'active' AND u.is_active)
               OR ($3 = 'suspended' AND NOT u.is_active AND u.merged_into_id IS NULL)
               OR ($3 = 'merged' AND u.merged_into_id IS NOT NULL))
        GROUP BY u.id
        ORDER BY u.family_name, u.given_name
        LIMIT ${PAGE_SIZE} OFFSET $4`,
      [params.q || null, params.role ?? null, params.status ?? null, (params.page - 1) * PAGE_SIZE],
    );
    return rows;
  }

  async detail(id: string) {
    const user = await this.db.one(
      `SELECT id, email, given_name, family_name, affiliation, country, orcid, degrees, reviewing_interests,
              is_active, suspended_at, suspended_reason, merged_into_id, board_listed_at, email_verified_at,
              mfa_enabled_at, created_at
         FROM users WHERE id = $1`,
      [id],
    );
    if (!user) throw new NotFoundException('No such user');
    const roles = await this.sessions.rolesOf(id);
    const { rows: sessions } = await this.db.query(
      `SELECT id, created_at, last_seen_at, ip_address::text, user_agent FROM sessions
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_seen_at DESC`,
      [id],
    );
    return { ...user, roles, sessions };
  }

  // Everything the user did, and everything done to their account.
  async activity(id: string, page = 1) {
    const { rows } = await this.db.query(
      `SELECT e.id, e.occurred_at, e.action, e.actor_role, e.subject_type, e.subject_id, e.payload, e.ip_address::text,
              coalesce(a.given_name || ' ' || a.family_name, 'system') AS actor
         FROM audit_events e LEFT JOIN users a ON a.id = e.actor_id
        WHERE e.actor_id = $1 OR (e.subject_type = 'user' AND e.subject_id = $1::text)
        ORDER BY e.id DESC LIMIT ${PAGE_SIZE} OFFSET $2`,
      [id, (page - 1) * PAGE_SIZE],
    );
    return rows;
  }

  async create(auth: AuthContext, body: z.output<typeof adminCreateUserSchema>) {
    for (const r of body.roles) this.checkRole(auth, r.role, r.section_id);
    const id = await this.db.tx(async (q) => {
      const clash = await this.db.one('SELECT 1 FROM users WHERE email = $1 OR orcid = $2', [body.email, body.orcid], q);
      if (clash) throw new ConflictException('An account with this email or ORCID iD already exists');
      const { rows } = await q.query<{ id: string }>(
        `INSERT INTO users (email, given_name, family_name, affiliation, country, orcid, reviewing_interests)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [body.email, body.given_name, body.family_name, body.affiliation, body.country, body.orcid, body.reviewing_interests],
      );
      const userId = rows[0]!.id;
      for (const r of body.roles) {
        await q.query('INSERT INTO user_roles (user_id, role, section_id, granted_by) VALUES ($1, $2, $3, $4)', [
          userId,
          r.role,
          r.section_id,
          auth.user.id,
        ]);
      }
      await this.log.record(
        auth,
        {
          action: 'admin.user_created',
          subjectType: 'user',
          subjectId: userId,
          justification: body.justification,
          payload: { email: body.email, roles: body.roles },
        },
        q,
      );
      return userId;
    });
    await this.auth.sendPasswordLink(id, 'account_created', ACCOUNT_LINK_HOURS);
    return { id };
  }

  async updateProfile(auth: AuthContext, id: string, body: z.output<typeof adminProfileSchema>) {
    const { justification, board_listed, ...fields } = body;
    await this.db.tx(async (q) => {
      await this.target(auth, id, q);
      const sets: string[] = [];
      const values: unknown[] = [id];
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) continue;
        values.push(value);
        sets.push(`${key} = $${values.length}`);
      }
      if (board_listed !== undefined) sets.push(`board_listed_at = ${board_listed ? 'coalesce(board_listed_at, now())' : 'NULL'}`);
      if (sets.length === 0) throw new BadRequestException('Nothing to change');
      await q.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1`, values);
      await this.log.record(
        auth,
        {
          action: 'admin.user_updated',
          subjectType: 'user',
          subjectId: id,
          justification,
          payload: { changed: [...Object.keys(fields).filter((k) => fields[k as keyof typeof fields] !== undefined), ...(board_listed !== undefined ? ['board_listed'] : [])], board_listed },
        },
        q,
      );
    });
  }

  // ---------------------------------------------------------- roles

  async grant(auth: AuthContext, id: string, body: z.output<typeof adminRoleSchema>) {
    this.checkRole(auth, body.role, body.section_id);
    await this.db.tx(async (q) => {
      await this.target(auth, id, q);
      await this.checkSection(body.section_id, q);
      const inserted = await q.query(
        `INSERT INTO user_roles (user_id, role, section_id, granted_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [id, body.role, body.section_id, auth.user.id],
      );
      if (inserted.rowCount === 0) throw new ConflictException('The user already holds that role');
      await this.log.record(
        auth,
        { action: 'role.granted', subjectType: 'user', subjectId: id, justification: body.justification, payload: { role: body.role, section_id: body.section_id } },
        q,
      );
    });
  }

  async revoke(auth: AuthContext, id: string, body: z.output<typeof adminRoleSchema>) {
    this.checkRole(auth, body.role, body.section_id);
    await this.db.tx(async (q) => {
      await this.target(auth, id, q);
      const deleted = await q.query(
        `DELETE FROM user_roles WHERE user_id = $1 AND role = $2 AND section_id IS NOT DISTINCT FROM $3`,
        [id, body.role, body.section_id],
      );
      if (deleted.rowCount === 0) throw new NotFoundException('The user does not hold that role');
      await this.log.record(
        auth,
        { action: 'role.revoked', subjectType: 'user', subjectId: id, justification: body.justification, payload: { role: body.role, section_id: body.section_id } },
        q,
      );
    });
  }

  // ------------------------------------------------- account controls

  async suspend(auth: AuthContext, id: string, justification: string) {
    if (id === auth.user.id) throw new ConflictException('You cannot suspend your own account');
    await this.db.tx(async (q) => {
      const u = await this.target(auth, id, q);
      if (!u.is_active) throw new ConflictException('The account is already suspended');
      await q.query('UPDATE users SET is_active = false, suspended_at = now(), suspended_reason = $2 WHERE id = $1', [id, justification]);
      const revoked = await this.sessions.revokeAllFor(id, q);
      await this.log.record(auth, { action: 'admin.user_suspended', subjectType: 'user', subjectId: id, justification, payload: { sessions_revoked: revoked } }, q);
    });
  }

  async reactivate(auth: AuthContext, id: string, justification: string) {
    await this.db.tx(async (q) => {
      const u = await this.target(auth, id, q);
      if (u.is_active) throw new ConflictException('The account is active');
      if (u.merged_into_id) throw new ConflictException('A merged account cannot be reactivated');
      await q.query('UPDATE users SET is_active = true, suspended_at = NULL, suspended_reason = NULL WHERE id = $1', [id]);
      await this.log.record(auth, { action: 'admin.user_reactivated', subjectType: 'user', subjectId: id, justification }, q);
    });
  }

  // Clears the password, ends every session and emails a reset link.
  async forcePasswordReset(auth: AuthContext, id: string, justification: string) {
    await this.db.tx(async (q) => {
      await this.target(auth, id, q);
      await q.query('UPDATE users SET password_hash = NULL WHERE id = $1', [id]);
      const revoked = await this.sessions.revokeAllFor(id, q);
      await this.log.record(auth, { action: 'admin.password_reset_forced', subjectType: 'user', subjectId: id, justification, payload: { sessions_revoked: revoked } }, q);
    });
    await this.auth.sendPasswordLink(id, 'password_reset', RESET_LINK_HOURS);
  }

  // A reset link without ending the user's sessions or clearing the password
  // (the prototype's "Reset link"). Emailed when there is a mail service;
  // shown to the admin only where there is none. The link itself is never
  // written to the audit log.
  async resetLink(auth: AuthContext, id: string, justification: string): Promise<{ emailed: boolean; link?: string; expires_in_hours: number }> {
    const shown = !this.env.SMTP_ENABLED;
    await this.db.tx(async (q) => {
      await this.target(auth, id, q);
      await this.log.record(auth, { action: 'admin.reset_link_issued', subjectType: 'user', subjectId: id, justification, payload: { shown_on_screen: shown } }, q);
    });
    if (!shown) {
      await this.auth.sendPasswordLink(id, 'password_reset', RESET_LINK_HOURS);
      return { emailed: true, expires_in_hours: RESET_LINK_HOURS };
    }
    return { emailed: false, link: await this.auth.passwordLink(id, MANUAL_LINK_HOURS), expires_in_hours: MANUAL_LINK_HOURS };
  }

  async revokeSessions(auth: AuthContext, id: string, justification: string) {
    await this.db.tx(async (q) => {
      await this.target(auth, id, q);
      const revoked = await this.sessions.revokeAllFor(id, q);
      await this.log.record(auth, { action: 'admin.sessions_revoked', subjectType: 'user', subjectId: id, justification, payload: { sessions_revoked: revoked } }, q);
    });
  }

  // Merges a duplicate account into the one to keep. Everything that points
  // at the duplicate and may be changed is moved; audit_events cannot be
  // changed (append-only), so the duplicate's row stays, deactivated, with
  // merged_into_id set — its history remains attributable.
  async merge(auth: AuthContext, duplicateId: string, body: z.output<typeof adminMergeSchema>) {
    const keepId = body.into_user_id;
    if (keepId === duplicateId) throw new BadRequestException('Choose a different account to merge into');
    await this.db.tx(async (q) => {
      const dup = await this.target(auth, duplicateId, q);
      const keep = await this.target(auth, keepId, q);
      if (dup.merged_into_id) throw new ConflictException('That account has already been merged');
      if (keep.merged_into_id) throw new ConflictException('Cannot merge into a merged account');

      const clash = await this.db.one(
        `SELECT 1 FROM review_assignments a JOIN review_assignments b ON a.round_id = b.round_id
          WHERE a.reviewer_id = $1 AND b.reviewer_id = $2`,
        [duplicateId, keepId],
        q,
      );
      if (clash) throw new ConflictException('Both accounts were invited to review the same round; resolve that first');

      const moved: Record<string, number> = {};
      const move = async (label: string, sql: string) => {
        moved[label] = (await q.query(sql, [duplicateId, keepId])).rowCount ?? 0;
      };
      await move('submissions', 'UPDATE submissions SET submitter_id = $2 WHERE submitter_id = $1');
      await move('handled_submissions', 'UPDATE submissions SET handling_editor_id = $2 WHERE handling_editor_id = $1');
      await move('contributors', 'UPDATE contributors SET user_id = $2 WHERE user_id = $1');
      await move('review_assignments', 'UPDATE review_assignments SET reviewer_id = $2 WHERE reviewer_id = $1');
      await move('assignments_made', 'UPDATE review_assignments SET assigned_by = $2 WHERE assigned_by = $1');
      await move('decisions', 'UPDATE editorial_decisions SET decided_by = $2 WHERE decided_by = $1');
      await move('files', 'UPDATE submission_files SET uploaded_by = $2 WHERE uploaded_by = $1');
      await move(
        'roles',
        `INSERT INTO user_roles (user_id, role, section_id, granted_by, granted_at)
           SELECT $2, role, section_id, granted_by, granted_at FROM user_roles WHERE user_id = $1
         ON CONFLICT DO NOTHING`,
      );
      await q.query('DELETE FROM user_roles WHERE user_id = $1', [duplicateId]);
      await q.query(
        `UPDATE users SET is_active = false, merged_into_id = $2, suspended_at = now(),
                suspended_reason = 'Merged into another account', board_listed_at = NULL
          WHERE id = $1`,
        [duplicateId, keepId],
      );
      moved.sessions_revoked = await this.sessions.revokeAllFor(duplicateId, q);
      const payload = { duplicate_id: duplicateId, kept_id: keepId, moved };
      await this.log.record(auth, { action: 'admin.users_merged', subjectType: 'user', subjectId: keepId, justification: body.justification, payload }, q);
      await this.log.record(auth, { action: 'admin.users_merged', subjectType: 'user', subjectId: duplicateId, justification: body.justification, payload }, q);
    });
  }

  // ---------------------------------------------------------- helpers

  // Loads the target user; only a site admin may act on a site admin.
  private async target(auth: AuthContext, id: string, q: Queryable) {
    const user = await this.db.one<{ id: string; is_active: boolean; merged_into_id: string | null }>(
      'SELECT id, is_active, merged_into_id FROM users WHERE id = $1 FOR UPDATE',
      [id],
      q,
    );
    if (!user) throw new NotFoundException('No such user');
    if (!hasRole(auth, 'site_admin')) {
      const isAdmin = await this.db.one(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'site_admin'`, [id], q);
      if (isAdmin) throw new ForbiddenException('Only a site admin can act on a site admin account');
    }
    return user;
  }

  private checkRole(auth: AuthContext, role: RoleName, sectionId: number | null) {
    if (role === 'site_admin' && !hasRole(auth, 'site_admin')) {
      throw new ForbiddenException('Only a site admin can grant or revoke site admin');
    }
    if (role === 'section_editor' && sectionId === null) {
      throw new BadRequestException('A section editor must be scoped to a section');
    }
    if (role !== 'section_editor' && sectionId !== null) {
      throw new BadRequestException('Only the section editor role is section-scoped');
    }
  }

  private async checkSection(sectionId: number | null, q: Queryable) {
    if (sectionId === null) return;
    const section = await this.db.one('SELECT 1 FROM sections WHERE id = $1', [sectionId], q);
    if (!section) throw new BadRequestException('No such section');
  }
}

@Controller('admin/users')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get()
  list(@Query(new ZodPipe(adminUserSearchSchema)) query: z.output<typeof adminUserSearchSchema>) {
    return this.users.list(query);
  }

  @Post()
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(adminCreateUserSchema)) body: z.output<typeof adminCreateUserSchema>) {
    return this.users.create(auth, body);
  }

  @Get(':id')
  detail(@Param('id', uuid) id: string) {
    return this.users.detail(id);
  }

  @Get(':id/activity')
  activity(@Param('id', uuid) id: string, @Query('page') page?: string) {
    return this.users.activity(id, Math.max(1, Number(page) || 1));
  }

  @Patch(':id')
  @HttpCode(204)
  update(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(adminProfileSchema)) body: z.output<typeof adminProfileSchema>) {
    return this.users.updateProfile(auth, id, body);
  }

  @Post(':id/roles')
  @HttpCode(204)
  grant(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(adminRoleSchema)) body: z.output<typeof adminRoleSchema>) {
    return this.users.grant(auth, id, body);
  }

  @Delete(':id/roles')
  @HttpCode(204)
  revoke(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(adminRoleSchema)) body: z.output<typeof adminRoleSchema>) {
    return this.users.revoke(auth, id, body);
  }

  @Post(':id/suspend')
  @HttpCode(204)
  suspend(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.users.suspend(auth, id, body.justification);
  }

  @Post(':id/reactivate')
  @HttpCode(204)
  reactivate(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.users.reactivate(auth, id, body.justification);
  }

  @Post(':id/force-password-reset')
  @HttpCode(204)
  forceReset(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.users.forcePasswordReset(auth, id, body.justification);
  }

  @Post(':id/reset-link')
  resetLink(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.users.resetLink(auth, id, body.justification);
  }

  @Post(':id/revoke-sessions')
  @HttpCode(204)
  revokeSessions(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.users.revokeSessions(auth, id, body.justification);
  }

  @Post(':id/merge')
  @HttpCode(204)
  merge(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(adminMergeSchema)) body: z.output<typeof adminMergeSchema>) {
    return this.users.merge(auth, id, body);
  }
}
