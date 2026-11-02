import { Global, Injectable, Module } from '@nestjs/common';
import type { RoleName } from '@jbi/shared';
import { Database, type Queryable } from '../db/database';
import type { RequestMeta } from '../common/request';

export interface AuditEvent {
  // The journal the event belongs to (Phase 9). null only for a sign-in or
  // platform action with no journal (the table's check enforces it).
  journalId: string | null;
  actorId: string | null;
  actorRole?: RoleName | null;
  action: string; // dotted, e.g. 'auth.login', 'review.submitted'
  subjectType: string; // 'user', 'submission', ...
  subjectId: string;
  payload?: Record<string, unknown>;
  meta?: RequestMeta;
}

// audit_events is append-only (enforced by trigger). This service only ever
// inserts. Pass the transaction's client so the event commits or rolls back
// with the change it describes.
@Injectable()
export class AuditService {
  constructor(private readonly db: Database) {}

  async record(event: AuditEvent, q: Queryable = this.db): Promise<void> {
    await q.query(
      `INSERT INTO audit_events
         (journal_id, actor_id, actor_role, action, subject_type, subject_id, payload, ip_address, user_agent)
       VALUES ($9, $1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        event.actorId,
        event.actorRole ?? null,
        event.action,
        event.subjectType,
        event.subjectId,
        JSON.stringify(event.payload ?? {}),
        event.meta?.ip ?? null,
        event.meta?.userAgent ?? null,
        event.journalId,
      ],
    );
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
