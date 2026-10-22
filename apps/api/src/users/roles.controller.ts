import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { grantRoleSchema, ROLE_ADMIN_ROLES } from '@agriome/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { actingRole, hasRole, type AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { Database } from '../db/database';

type Grant = z.output<typeof grantRoleSchema>;

// Minimal role administration for Phase 1 (F11: everything beyond Author and
// Reader is granted by a Journal Manager). The full admin portal is Phase 2.
@Controller('admin/users')
@Roles(...ROLE_ADMIN_ROLES)
export class RolesController {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async find(@Query('email') email?: string) {
    if (!email) throw new BadRequestException('email query parameter is required');
    const { rows } = await this.db.query(
      `SELECT u.id, u.email, u.given_name, u.family_name, u.affiliation, u.orcid,
              coalesce(json_agg(json_build_object('role', r.role, 'section_id', r.section_id))
                       FILTER (WHERE r.id IS NOT NULL), '[]') AS roles
         FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
        WHERE u.email ILIKE '%' || $1 || '%'
        GROUP BY u.id ORDER BY u.email LIMIT 20`,
      [email],
    );
    return rows;
  }

  @Post(':userId/roles')
  @HttpCode(204)
  async grant(
    @Auth() auth: AuthContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(grantRoleSchema)) body: Grant,
  ) {
    await this.check(auth, userId, body);
    const result = await this.db.tx(async (q) => {
      const inserted = await q.query(
        `INSERT INTO user_roles (user_id, role, section_id, granted_by)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [userId, body.role, body.section_id, auth.user.id],
      );
      if (inserted.rowCount === 0) return false;
      await this.audit.record(
        {
          actorId: auth.user.id,
          actorRole: actingRole(auth, ROLE_ADMIN_ROLES),
          action: 'role.granted',
          subjectType: 'user',
          subjectId: userId,
          payload: { role: body.role, section_id: body.section_id },
          meta: auth.meta,
        },
        q,
      );
      return true;
    });
    if (!result) throw new ConflictException('The user already holds that role');
  }

  @Delete(':userId/roles')
  @HttpCode(204)
  async revoke(
    @Auth() auth: AuthContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(grantRoleSchema)) body: Grant,
  ) {
    await this.check(auth, userId, body);
    const removed = await this.db.tx(async (q) => {
      const deleted = await q.query(
        `DELETE FROM user_roles
          WHERE user_id = $1 AND role = $2 AND section_id IS NOT DISTINCT FROM $3`,
        [userId, body.role, body.section_id],
      );
      if (deleted.rowCount === 0) return false;
      await this.audit.record(
        {
          actorId: auth.user.id,
          actorRole: actingRole(auth, ROLE_ADMIN_ROLES),
          action: 'role.revoked',
          subjectType: 'user',
          subjectId: userId,
          payload: { role: body.role, section_id: body.section_id },
          meta: auth.meta,
        },
        q,
      );
      return true;
    });
    if (!removed) throw new NotFoundException('The user does not hold that role');
  }

  private async check(auth: AuthContext, userId: string, body: Grant): Promise<void> {
    if (body.role === 'site_admin' && !hasRole(auth, 'site_admin')) {
      throw new ForbiddenException('Only a site admin can grant or revoke site admin');
    }
    if (body.role === 'section_editor' && body.section_id === null) {
      throw new BadRequestException('A section editor must be scoped to a section');
    }
    if (body.role !== 'section_editor' && body.section_id !== null) {
      throw new BadRequestException('Only the section editor role is section-scoped');
    }
    const exists = await this.db.one('SELECT 1 FROM users WHERE id = $1', [userId]);
    if (!exists) throw new NotFoundException('No such user');
    if (body.section_id !== null) {
      const section = await this.db.one('SELECT 1 FROM sections WHERE id = $1', [body.section_id]);
      if (!section) throw new BadRequestException('No such section');
    }
  }
}
