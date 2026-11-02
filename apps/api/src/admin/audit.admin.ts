import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { auditQuerySchema, ROLE_ADMIN_ROLES } from '@jbi/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { Database } from '../db/database';

const PAGE_SIZE = 100;
const EXPORT_LIMIT = 50_000;

type AuditQuery = z.output<typeof auditQuerySchema>;

// The audit log: searchable, filterable, exportable — and read-only. There is
// no write route here, and the database trigger refuses UPDATE and DELETE.
// A journal's admins see their journal's events only (Phase 9).
@Controller('admin/audit')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminAuditController {
  constructor(private readonly db: Database) {}

  private query(journalId: string, p: AuditQuery, limit: number, offset: number) {
    return this.db.query<{
      id: string;
      occurred_at: Date;
      actor: string;
      actor_id: string | null;
      actor_role: string | null;
      action: string;
      subject_type: string;
      subject_id: string;
      payload: Record<string, unknown>;
      ip_address: string | null;
    }>(
      `SELECT e.id, e.occurred_at, coalesce(u.given_name || ' ' || u.family_name, 'system') AS actor, e.actor_id,
              e.actor_role, e.action, e.subject_type, e.subject_id, e.payload, e.ip_address::text
         FROM audit_events e LEFT JOIN users u ON u.id = e.actor_id
        WHERE e.journal_id = $8
          AND ($1::text IS NULL OR e.action ILIKE $1 || '%')
          AND ($2::uuid IS NULL OR e.actor_id = $2)
          AND ($3::text IS NULL OR e.subject_type = $3)
          AND ($4::text IS NULL OR e.subject_id = $4)
          AND ($5::date IS NULL OR e.occurred_at >= $5::date)
          AND ($6::date IS NULL OR e.occurred_at < $6::date + 1)
          AND ($7::text IS NULL OR e.payload::text ILIKE '%' || $7 || '%' OR e.subject_id ILIKE '%' || $7 || '%'
               OR (u.given_name || ' ' || u.family_name) ILIKE '%' || $7 || '%')
        ORDER BY e.id DESC
        LIMIT ${limit} OFFSET ${offset}`,
      [p.action || null, p.actor_id ?? null, p.subject_type || null, p.subject_id || null, p.from ?? null, p.to ?? null, p.q || null, journalId],
    );
  }

  @Get()
  async list(@Auth() auth: AuthContext, @Query(new ZodPipe(auditQuerySchema)) p: AuditQuery) {
    return (await this.query(auth.journalId, p, PAGE_SIZE, (p.page - 1) * PAGE_SIZE)).rows;
  }

  @Get('export.csv')
  async export(@Auth() auth: AuthContext, @Query(new ZodPipe(auditQuerySchema)) p: AuditQuery, @Res() res: Response) {
    const { rows } = await this.query(auth.journalId, p, EXPORT_LIMIT, 0);
    const cell = (v: unknown) => {
      const s = v === null || v === undefined ? '' : typeof v === 'string' ? v : v instanceof Date ? v.toISOString() : JSON.stringify(v);
      // Quote everything; neutralise spreadsheet formulas.
      return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
    };
    const header = ['id', 'occurred_at', 'actor', 'actor_id', 'actor_role', 'action', 'subject_type', 'subject_id', 'payload', 'ip_address'];
    const lines = [header.join(','), ...rows.map((r) => header.map((h) => cell(r[h as keyof typeof r])).join(','))];
    res.set({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
    });
    res.send(lines.join('\r\n'));
  }
}
