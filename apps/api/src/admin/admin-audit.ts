import { Injectable } from '@nestjs/common';
import { ROLE_ADMIN_ROLES } from '@jbi/shared';
import { AuditService } from '../audit/audit.service';
import { actingRole, type AuthContext } from '../auth/auth-context';
import type { Queryable } from '../db/database';

// Every admin action is itself an audit event carrying its justification
// (DELIVERY_PLAN Phase 2). One helper so no action can forget it.
@Injectable()
export class AdminAudit {
  constructor(private readonly audit: AuditService) {}

  record(
    auth: AuthContext,
    e: { action: string; subjectType: string; subjectId: string; justification: string; payload?: Record<string, unknown> },
    q?: Queryable,
  ): Promise<void> {
    return this.audit.record(
      {
        journalId: auth.journalId,
        actorId: auth.user.id,
        actorRole: actingRole(auth, ROLE_ADMIN_ROLES),
        action: e.action,
        subjectType: e.subjectType,
        subjectId: e.subjectId,
        payload: { justification: e.justification, ...(e.payload ?? {}) },
        meta: auth.meta,
      },
      q,
    );
  }
}
