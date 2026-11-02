import {
  Controller,
  ConflictException,
  HttpCode,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CLEAN_REVISION_KINDS } from '@jbi/shared';
import { AuditService } from '../audit/audit.service';
import { actingRole, type AuthContext } from '../auth/auth-context';
import { Auth } from '../auth/decorators';
import { Database } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { AccessService, type SubmissionRow } from '../submissions/access.service';
import { type AssignmentRow, ReviewersService } from './reviewers.service';

// The revision round: the author uploads a revised manuscript and a response
// to the reviewers, then resubmits. A new round opens, the files join it, and
// the reviewers who reported on the previous round are re-invited by default.
@Injectable()
export class RevisionService {
  constructor(
    private readonly db: Database,
    private readonly access: AccessService,
    private readonly reviewers: ReviewersService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
  ) {}

  async resubmit(auth: AuthContext, id: string): Promise<{ round: number; reinvited: number }> {
    const result = await this.db.tx(async (q) => {
      const s = await this.access.asSubmitter(auth, id, q, true);
      this.access.assertWritable(s);
      if (s.stage !== 'revision_requested') {
        throw new ConflictException('No revision has been requested for this submission');
      }
      const { rows: pending } = await q.query<{ kind: string }>(
        'SELECT DISTINCT kind FROM submission_files WHERE submission_id = $1 AND journal_id = $2 AND round_id IS NULL',
        [s.id, auth.journalId],
      );
      const kinds = new Set(pending.map((r) => r.kind));
      const missing = [
        !CLEAN_REVISION_KINDS.some((k) => kinds.has(k)) && 'revised manuscript',
        !kinds.has('response_to_reviewers') && 'response to reviewers',
      ].filter((m): m is string => m !== false);
      if (missing.length > 0) {
        throw new UnprocessableEntityException({ message: 'The revision is not complete', missing });
      }

      const previous = s.current_round;
      const next = previous + 1;
      const { rows: round } = await q.query<{ id: string }>(
        'INSERT INTO submission_rounds (journal_id, submission_id, round_number) VALUES ($3, $1, $2) RETURNING id',
        [s.id, next, auth.journalId],
      );
      await q.query('UPDATE submission_files SET round_id = $2 WHERE submission_id = $1 AND journal_id = $3 AND round_id IS NULL', [
        s.id,
        round[0]!.id,
        auth.journalId,
      ]);
      await q.query(`UPDATE submissions SET current_round = $2, stage = 'under_review' WHERE id = $1 AND journal_id = $3`, [
        s.id,
        next,
        auth.journalId,
      ]);
      await this.audit.record(
        {
          journalId: auth.journalId,
          actorId: auth.user.id,
          actorRole: actingRole(auth, ['author']),
          action: 'submission.resubmitted',
          subjectType: 'submission',
          subjectId: s.id,
          payload: { round: next },
          meta: auth.meta,
        },
        q,
      );

      // Re-invite, by default, everyone who reported on the previous round.
      const { rows: previousReviewers } = await q.query<{ reviewer_id: string; assigned_by: string }>(
        `SELECT a.reviewer_id, a.assigned_by
           FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
          WHERE a.submission_id = $1 AND a.journal_id = $3 AND r.round_number = $2 AND a.status = 'submitted'
          ORDER BY a.id`,
        [s.id, previous, auth.journalId],
      );
      const current: SubmissionRow = { ...s, current_round: next, stage: 'under_review' };
      const invited: AssignmentRow[] = [];
      for (const r of previousReviewers) {
        const conflicts = await this.reviewers.conflicts(r.reviewer_id, current, q);
        if (conflicts.length > 0) {
          await this.audit.record(
            {
              journalId: auth.journalId,
              actorId: null,
              action: 'review.reinvite_skipped',
              subjectType: 'submission',
              subjectId: s.id,
              payload: { reviewer_id: r.reviewer_id, round: next, conflicts },
            },
            q,
          );
          continue;
        }
        invited.push(
          await this.reviewers.createAssignment(current, r.reviewer_id, r.assigned_by, { journalId: auth.journalId, actorId: null }, q, {
            reinvited: true,
          }),
        );
      }
      return { s: current, invited };
    });

    for (const a of result.invited) await this.reviewers.sendInvitation(a, result.s);
    await this.notify.toEditors(
      auth.journalId,
      result.s.id,
      result.s.reference ?? '',
      `Revision received (round ${result.s.current_round})`,
      `${result.invited.length} previous reviewer(s) re-invited automatically. Re-run the similarity check before accepting.`,
    );
    const link = await this.notify.link(auth.journalId, `/submissions/${result.s.id}`);
    await this.notify.user(
      auth.journalId,
      auth.user.id,
      'revision_confirmation',
      () => ({
        reference: result.s.reference ?? '',
        title: result.s.title,
        link,
      }),
      { submissionId: result.s.id },
    );
    return { round: result.s.current_round, reinvited: result.invited.length };
  }
}

@Controller('submissions')
export class RevisionController {
  constructor(private readonly revisions: RevisionService) {}

  // Author route; the author guard runs inside (only the submitter, 403).
  @Post(':id/resubmit')
  @HttpCode(200)
  resubmit(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.revisions.resubmit(auth, id);
  }
}
