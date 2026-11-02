import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  adminOverrideDecisionSchema,
  adminReassignSchema,
  adminSubmissionSearchSchema,
  justified,
  ROLE_ADMIN_ROLES,
  EDITORIAL_ROLES,
  type DecisionKind,
  type SubmissionStage,
} from '@jbi/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { Database, type Queryable } from '../db/database';
import { EditorialService } from '../editorial/editorial.service';
import { NotifyService } from '../mail/notify.service';
import type { SubmissionRow } from '../submissions/access.service';
import { AdminAudit } from './admin-audit';

const uuid = new ParseUUIDPipe({ version: '4' });
const PAGE_SIZE = 50;

// Where an overridden decision leaves the submission.
const STAGE_AFTER: Record<DecisionKind, SubmissionStage> = {
  desk_reject: 'desk_rejected',
  send_to_review: 'under_review',
  accept: 'accepted',
  minor_revision: 'revision_requested',
  major_revision: 'revision_requested',
  reject: 'rejected',
};

const CLOSED: SubmissionStage[] = ['desk_rejected', 'rejected', 'withdrawn', 'published'];

@Injectable()
export class AdminSubmissionsService {
  constructor(
    private readonly db: Database,
    private readonly log: AdminAudit,
    private readonly editorial: EditorialService,
    private readonly notify: NotifyService,
  ) {}

  // Every submission, any stage, drafts included.
  async list(journalId: string, p: z.output<typeof adminSubmissionSearchSchema>) {
    const { rows } = await this.db.query(
      `SELECT s.id, s.reference, s.title, s.stage, s.article_type, s.current_round, s.is_in_house,
              s.submitted_at, s.created_at, s.frozen_at, s.publication_blocked_at, s.misconduct_flagged_at,
              sec.title AS section_title, u.given_name || ' ' || u.family_name AS submitter,
              h.given_name || ' ' || h.family_name AS handling_editor
         FROM submissions s
         JOIN sections sec ON sec.id = s.section_id
         JOIN users u ON u.id = s.submitter_id
         LEFT JOIN users h ON h.id = s.handling_editor_id
        WHERE s.journal_id = $6
          AND ($1::text IS NULL OR s.reference ILIKE '%' || $1 || '%' OR s.title ILIKE '%' || $1 || '%'
               OR (u.given_name || ' ' || u.family_name) ILIKE '%' || $1 || '%')
          AND ($2::text IS NULL OR s.stage::text = $2)
          AND ($3::int IS NULL OR s.section_id = $3)
          AND ($4::text IS NULL
               OR ($4 = 'frozen' AND s.frozen_at IS NOT NULL)
               OR ($4 = 'blocked' AND s.publication_blocked_at IS NOT NULL)
               OR ($4 = 'misconduct' AND s.misconduct_flagged_at IS NOT NULL))
        ORDER BY s.created_at DESC
        LIMIT ${PAGE_SIZE} OFFSET $5`,
      [p.q || null, p.stage || null, p.section_id ?? null, p.flag ?? null, (p.page - 1) * PAGE_SIZE, journalId],
    );
    return rows;
  }

  async view(journalId: string, id: string) {
    return this.editorial.viewRow(await this.row(journalId, id));
  }

  // --------------------------------------------------------- freeze

  async freeze(auth: AuthContext, id: string, justification: string) {
    await this.change(auth, id, 'admin.submission_frozen', justification, async (s, q) => {
      if (s.frozen_at) throw new ConflictException('Already frozen');
      await q.query('UPDATE submissions SET frozen_at = now(), frozen_reason = $2 WHERE id = $1 AND journal_id = $3', [id, justification, auth.journalId]);
    });
  }

  async unfreeze(auth: AuthContext, id: string, justification: string) {
    await this.change(auth, id, 'admin.submission_unfrozen', justification, async (s, q) => {
      if (!s.frozen_at) throw new ConflictException('Not frozen');
      await q.query('UPDATE submissions SET frozen_at = NULL, frozen_reason = NULL WHERE id = $1 AND journal_id = $2', [id, auth.journalId]);
    });
  }

  // ------------------------------------------------------- withdraw

  // Withdrawal on the author's request or for cause. Open review
  // invitations are withdrawn too.
  async withdraw(auth: AuthContext, id: string, justification: string) {
    await this.change(auth, id, 'admin.submission_withdrawn', justification, async (s, q) => {
      if (CLOSED.includes(s.stage) || s.stage === 'withdrawn') throw new ConflictException(`The submission is ${s.stage}`);
      await q.query(
        `UPDATE submissions SET stage = 'withdrawn', closed_at = now(), withdrawn_at = now(), withdrawal_reason = $2
          WHERE id = $1 AND journal_id = $3`,
        [id, justification, auth.journalId],
      );
      const cancelled = await q.query(
        `UPDATE review_assignments SET status = 'cancelled', closed_reason = 'Submission withdrawn'
          WHERE submission_id = $1 AND journal_id = $2 AND status IN ('invited', 'accepted', 'in_progress', 'overdue')`,
        [id, auth.journalId],
      );
      return { previous_stage: s.stage, reviews_cancelled: cancelled.rowCount ?? 0 };
    });
  }

  // -------------------------------------------------------- reassign

  async reassign(auth: AuthContext, id: string, body: z.output<typeof adminReassignSchema>) {
    await this.change(auth, id, 'admin.submission_reassigned', body.justification, async (s, q) => {
      if (body.section_id !== undefined) {
        const section = await this.db.one('SELECT 1 FROM sections WHERE id = $1 AND journal_id = $2', [body.section_id, auth.journalId], q);
        if (!section) throw new UnprocessableEntityException('No such section');
      }
      if (body.handling_editor_id) {
        const editor = await this.db.one(
          `SELECT 1 FROM users u WHERE u.id = $1 AND u.is_active
              AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.journal_id = $3 AND r.role = ANY($2::role_name[]))`,
          [body.handling_editor_id, EDITORIAL_ROLES, auth.journalId],
          q,
        );
        if (!editor) throw new UnprocessableEntityException('The handling editor must be an active editor');
        const author = await this.db.one(
          `SELECT 1 FROM submissions s WHERE s.id = $1 AND s.journal_id = $3 AND (s.submitter_id = $2 OR EXISTS (
             SELECT 1 FROM contributors c JOIN users u ON u.id = $2
              WHERE c.submission_id = s.id AND (c.user_id = u.id OR c.orcid = u.orcid OR c.email = u.email)))`,
          [id, body.handling_editor_id, auth.journalId],
          q,
        );
        if (author) throw new UnprocessableEntityException('The handling editor is an author of this submission');
      }
      await q.query(
        `UPDATE submissions
            SET section_id = coalesce($2, section_id),
                handling_editor_id = CASE WHEN $4 THEN $3::uuid ELSE handling_editor_id END
          WHERE id = $1 AND journal_id = $5`,
        [id, body.section_id ?? null, body.handling_editor_id ?? null, body.handling_editor_id !== undefined, auth.journalId],
      );
      return {
        from: { section_id: s.section_id, handling_editor_id: s.handling_editor_id },
        to: { section_id: body.section_id ?? s.section_id, handling_editor_id: body.handling_editor_id === undefined ? s.handling_editor_id : body.handling_editor_id },
      };
    });
  }

  // ------------------------------------------------ override decision

  // Records any decision, bypassing the workflow gates. The justification is
  // mandatory and the decision is marked as an override in the audit log.
  async overrideDecision(auth: AuthContext, id: string, body: z.output<typeof adminOverrideDecisionSchema>) {
    const s = await this.change(auth, id, 'admin.decision_overridden', body.justification, async (s, q) => {
      if (s.stage === 'incomplete') throw new ConflictException('The author has not submitted this yet');
      if (s.stage === 'published') throw new ConflictException('Published articles are corrected or retracted, not re-decided');
      await q.query(
        `INSERT INTO editorial_decisions (journal_id, submission_id, round_id, decided_by, decision, letter_to_author, internal_note)
         VALUES ($7, $1, (SELECT id FROM submission_rounds WHERE submission_id = $1 AND round_number = $2 AND journal_id = $7), $3, $4, $5, $6)`,
        [id, s.current_round, auth.user.id, body.decision, body.letter_to_author, `Admin override: ${body.justification}`, auth.journalId],
      );
      const stage = STAGE_AFTER[body.decision];
      await q.query(
        `UPDATE submissions
            SET stage = $2::submission_stage,
                first_decision_at = CASE WHEN $3 THEN coalesce(first_decision_at, now()) ELSE first_decision_at END,
                accepted_at = CASE WHEN $2 = 'accepted' THEN now() ELSE accepted_at END,
                closed_at = CASE WHEN $2 IN ('rejected', 'desk_rejected') THEN now() ELSE closed_at END
          WHERE id = $1 AND journal_id = $4`,
        [id, stage, body.decision !== 'send_to_review', auth.journalId],
      );
      if (body.decision !== 'send_to_review') {
        await q.query(
          `UPDATE review_assignments SET status = 'cancelled', closed_reason = 'Decision made by administrative override'
            WHERE submission_id = $1 AND journal_id = $2 AND status IN ('invited', 'accepted', 'in_progress', 'overdue')`,
          [id, auth.journalId],
        );
      }
      return { decision: body.decision, previous_stage: s.stage, new_stage: stage };
    });
    if (body.decision !== 'send_to_review') await this.editorial.sendLetter(s, body.letter_to_author);
  }

  // ------------------------------------------------ block publication

  async blockPublication(auth: AuthContext, id: string, justification: string) {
    await this.change(auth, id, 'admin.publication_blocked', justification, async (s, q) => {
      if (s.publication_blocked_at) throw new ConflictException('Publication is already blocked');
      await q.query('UPDATE submissions SET publication_blocked_at = now(), publication_block_reason = $2 WHERE id = $1 AND journal_id = $3', [
        id,
        justification,
        auth.journalId,
      ]);
    });
  }

  async unblockPublication(auth: AuthContext, id: string, justification: string) {
    await this.change(auth, id, 'admin.publication_unblocked', justification, async (s, q) => {
      if (!s.publication_blocked_at) throw new ConflictException('Publication is not blocked');
      await q.query('UPDATE submissions SET publication_blocked_at = NULL, publication_block_reason = NULL WHERE id = $1 AND journal_id = $2', [
        id,
        auth.journalId,
      ]);
    });
  }

  // ---------------------------------------------------- misconduct

  // Flags a submission for a misconduct investigation (COPE). Editors see the
  // flag; the author does not.
  async flagMisconduct(auth: AuthContext, id: string, justification: string) {
    const s = await this.change(auth, id, 'admin.misconduct_flagged', justification, async (s, q) => {
      if (s.misconduct_flagged_at) throw new ConflictException('Already flagged');
      await q.query('UPDATE submissions SET misconduct_flagged_at = now(), misconduct_note = $2 WHERE id = $1 AND journal_id = $3', [
        id,
        justification,
        auth.journalId,
      ]);
    });
    await this.notify.toEditors(auth.journalId, s.id, s.reference ?? '', 'Flagged for a misconduct investigation', justification);
  }

  async clearMisconduct(auth: AuthContext, id: string, justification: string) {
    await this.change(auth, id, 'admin.misconduct_cleared', justification, async (s, q) => {
      if (!s.misconduct_flagged_at) throw new ConflictException('Not flagged');
      await q.query('UPDATE submissions SET misconduct_flagged_at = NULL, misconduct_note = NULL WHERE id = $1 AND journal_id = $2', [id, auth.journalId]);
    });
  }

  // ---------------------------------------------------------- helpers

  private async row(journalId: string, id: string, q?: Queryable, lock = false): Promise<SubmissionRow> {
    const s = await this.db.one<SubmissionRow>(
      `SELECT * FROM submissions WHERE id = $1 AND journal_id = $2${lock ? ' FOR UPDATE' : ''}`,
      [id, journalId],
      q,
    );
    if (!s) throw new NotFoundException('No such submission');
    return s;
  }

  // Locks the row, applies the change and writes the audit event, all in one
  // transaction. Admin actions work on frozen submissions — that is how they
  // are unfrozen, withdrawn or re-decided.
  private change(
    auth: AuthContext,
    id: string,
    action: string,
    justification: string,
    apply: (s: SubmissionRow, q: Queryable) => Promise<Record<string, unknown> | void>,
  ): Promise<SubmissionRow> {
    return this.db.tx(async (q) => {
      const s = await this.row(auth.journalId, id, q, true);
      const payload = (await apply(s, q)) ?? {};
      await this.log.record(auth, { action, subjectType: 'submission', subjectId: id, justification, payload }, q);
      return s;
    });
  }
}

@Controller('admin/submissions')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminSubmissionsController {
  constructor(private readonly subs: AdminSubmissionsService) {}

  @Get()
  list(@Auth() auth: AuthContext, @Query(new ZodPipe(adminSubmissionSearchSchema)) query: z.output<typeof adminSubmissionSearchSchema>) {
    return this.subs.list(auth.journalId, query);
  }

  @Get(':id')
  view(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.subs.view(auth.journalId, id);
  }

  @Post(':id/:action')
  @HttpCode(204)
  async act(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('action') action: string,
    @Body() raw: unknown,
  ) {
    const simple: Record<string, (a: AuthContext, i: string, j: string) => Promise<void>> = {
      freeze: (a, i, j) => this.subs.freeze(a, i, j),
      unfreeze: (a, i, j) => this.subs.unfreeze(a, i, j),
      withdraw: (a, i, j) => this.subs.withdraw(a, i, j),
      'block-publication': (a, i, j) => this.subs.blockPublication(a, i, j),
      'unblock-publication': (a, i, j) => this.subs.unblockPublication(a, i, j),
      'flag-misconduct': (a, i, j) => this.subs.flagMisconduct(a, i, j),
      'clear-misconduct': (a, i, j) => this.subs.clearMisconduct(a, i, j),
    };
    if (simple[action]) return simple[action](auth, id, new ZodPipe(justified).transform(raw).justification);
    if (action === 'reassign') return this.subs.reassign(auth, id, new ZodPipe(adminReassignSchema).transform(raw));
    if (action === 'override-decision') {
      return this.subs.overrideDecision(auth, id, new ZodPipe(adminOverrideDecisionSchema).transform(raw));
    }
    throw new NotFoundException('No such action');
  }
}
