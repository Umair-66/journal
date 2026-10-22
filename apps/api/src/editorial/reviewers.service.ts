import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { INVITATION_RESPONSE_DAYS, REVIEW_PERIOD_DAYS, type ReviewStatus } from '@agriome/shared';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { type AuthContext, editorialRole } from '../auth/auth-context';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import * as templates from '../mail/templates';
import { AccessService, type SubmissionRow } from '../submissions/access.service';
import { assertCanInvite, assertNoConflict } from '../workflow/gates';

const CO_AUTHORSHIP_YEARS = 3;

export interface AssignmentRow {
  id: string;
  public_id: string;
  submission_id: string;
  round_id: string;
  round_number: number;
  reviewer_id: string;
  assigned_by: string;
  status: ReviewStatus;
  invited_at: Date;
  responded_at: Date | null;
  response_due: Date;
  review_due: Date;
  completed_at: Date | null;
  reminders_sent: number;
  last_reminder_at: Date | null;
  escalated_at: Date | null;
}

export interface ReviewerSearch {
  q?: string;
  country?: string;
  affiliation?: string;
}

// "University of Agriculture, Faisalabad" and "university of agriculture
// faisalabad" are the same institution.
export function normaliseInstitution(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the /, '')
    .trim();
}

@Injectable()
export class ReviewersService {
  constructor(
    private readonly db: Database,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
  ) {}

  // ------------------------------------------------------------ search

  // Reviewer search by reviewing interests (or name), affiliation and country,
  // with current load. Conflicted reviewers are listed, flagged, and sorted last
  // — the editor sees why they cannot be used.
  async search(auth: AuthContext, submissionId: string, params: ReviewerSearch) {
    const s = await this.access.asEditor(auth, submissionId);
    const { rows } = await this.db.query<{
      id: string;
      given_name: string;
      family_name: string;
      email: string;
      affiliation: string | null;
      country: string | null;
      reviewing_interests: string[] | null;
      active_load: number;
      completed_last_year: number;
      declined_last_year: number;
      in_this_round: boolean;
    }>(
      `SELECT u.id, u.given_name, u.family_name, u.email, u.affiliation, u.country, u.reviewing_interests,
              (SELECT count(*)::int FROM review_assignments a
                WHERE a.reviewer_id = u.id AND a.status IN ('invited','accepted','in_progress','overdue')) AS active_load,
              (SELECT count(*)::int FROM review_assignments a
                WHERE a.reviewer_id = u.id AND a.status = 'submitted'
                  AND a.completed_at > now() - interval '1 year') AS completed_last_year,
              (SELECT count(*)::int FROM review_assignments a
                WHERE a.reviewer_id = u.id AND a.status IN ('declined','unresponsive')
                  AND a.invited_at > now() - interval '1 year') AS declined_last_year,
              EXISTS (SELECT 1 FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
                       WHERE a.reviewer_id = u.id AND a.submission_id = $1 AND r.round_number = $2) AS in_this_round
         FROM users u
        WHERE u.is_active
          AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'reviewer')
          AND ($3::text IS NULL
               OR EXISTS (SELECT 1 FROM unnest(u.reviewing_interests) i WHERE i ILIKE '%' || $3 || '%')
               OR (u.given_name || ' ' || u.family_name) ILIKE '%' || $3 || '%')
          AND ($4::text IS NULL OR u.country = upper($4))
          AND ($5::text IS NULL OR u.affiliation ILIKE '%' || $5 || '%')
        LIMIT 200`,
      [s.id, s.current_round, params.q || null, params.country || null, params.affiliation || null],
    );

    const results = await Promise.all(
      rows.map(async (r) => ({ ...r, conflicts: await this.conflicts(r.id, s) })),
    );
    return results
      .sort((a, b) => a.conflicts.length - b.conflicts.length || a.active_load - b.active_load)
      .slice(0, 50);
  }

  // ------------------------------------------------------------ COI

  // Conflict-of-interest reasons between a reviewer and a submission. Empty
  // means none found. Checks: the reviewer is an author; the reviewer shares
  // an institution with any author; the reviewer co-authored with any author
  // on a submission to Agriome in the last three years.
  async conflicts(reviewerId: string, s: SubmissionRow, q: Queryable = this.db): Promise<string[]> {
    const reviewer = await this.db.one<{ affiliation: string | null; orcid: string | null; email: string }>(
      'SELECT affiliation, orcid, email FROM users WHERE id = $1',
      [reviewerId],
      q,
    );
    if (!reviewer) return ['unknown reviewer'];
    const reasons: string[] = [];

    const { rows: authors } = await q.query<{
      given_name: string;
      family_name: string;
      affiliation: string;
      user_id: string | null;
      orcid: string;
      email: string;
    }>('SELECT given_name, family_name, affiliation, user_id, orcid, email FROM contributors WHERE submission_id = $1', [
      s.id,
    ]);

    const isAuthor =
      s.submitter_id === reviewerId ||
      authors.some((a) => a.user_id === reviewerId || a.orcid === reviewer.orcid || a.email === reviewer.email);
    if (isAuthor) reasons.push('the reviewer is an author of this manuscript');

    const institution = normaliseInstitution(reviewer.affiliation);
    if (institution) {
      const shared = authors.filter((a) => normaliseInstitution(a.affiliation) === institution);
      if (shared.length > 0) {
        reasons.push(
          `same institution as ${shared.map((a) => `${a.given_name} ${a.family_name}`).join(', ')} (${reviewer.affiliation})`,
        );
      }
    }

    const { rows: coAuthored } = await q.query<{ reference: string | null; name: string }>(
      `SELECT DISTINCT other.reference, mine.given_name || ' ' || mine.family_name AS name
         FROM submissions other
         JOIN contributors theirs ON theirs.submission_id = other.id
         JOIN contributors mine ON mine.submission_id = other.id
        WHERE other.id <> $1
          AND other.stage <> 'incomplete'
          AND other.submitted_at > now() - make_interval(years => $5)
          -- the reviewer is on the other paper …
          AND (theirs.user_id = $2 OR theirs.orcid = $3 OR theirs.email = $4)
          -- … together with someone who is an author of this one
          AND EXISTS (SELECT 1 FROM contributors c WHERE c.submission_id = $1
                       AND (c.orcid = mine.orcid OR c.email = mine.email))
          -- … and that someone is not the reviewer themself
          AND mine.orcid IS DISTINCT FROM $3 AND mine.email <> $4
          AND mine.user_id IS DISTINCT FROM $2`,
      [s.id, reviewerId, reviewer.orcid, reviewer.email, CO_AUTHORSHIP_YEARS],
    );
    for (const row of coAuthored) {
      reasons.push(`co-authored ${row.reference ?? 'a submission'} with ${row.name} within the last ${CO_AUTHORSHIP_YEARS} years`);
    }
    return reasons;
  }

  // ------------------------------------------------------------ invite

  async invite(auth: AuthContext, submissionId: string, reviewerId: string) {
    const { assignment, s } = await this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, submissionId, q, true);
      assertCanInvite(s.stage);

      const isReviewer = await this.db.one(
        `SELECT 1 FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'reviewer'
          WHERE u.id = $1 AND u.is_active`,
        [reviewerId],
        q,
      );
      if (!isReviewer) throw new UnprocessableEntityException('That user is not an active reviewer');
      assertNoConflict(await this.conflicts(reviewerId, s, q));

      const existing = await this.db.one(
        `SELECT 1 FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
          WHERE a.submission_id = $1 AND r.round_number = $2 AND a.reviewer_id = $3`,
        [s.id, s.current_round, reviewerId],
        q,
      );
      if (existing) throw new ConflictException('This reviewer has already been invited in this round');

      const assignment = await this.createAssignment(
        s,
        reviewerId,
        auth.user.id,
        { actorId: auth.user.id, actorRole: editorialRole(auth), meta: auth.meta },
        q,
      );
      return { assignment, s };
    });
    await this.sendInvitation(assignment, s);
    return { id: assignment.public_id };
  }

  // Shared with automatic re-invitation on resubmission, where the actor is
  // the system (actorId null) and the assignment stays in the name of the
  // editor who made the original one.
  async createAssignment(
    s: SubmissionRow,
    reviewerId: string,
    assignedBy: string,
    actor: Pick<AuditEvent, 'actorId' | 'actorRole' | 'meta'>,
    q: Queryable,
    payload: Record<string, unknown> = {},
  ) {
    const { rows } = await q.query<AssignmentRow>(
      `INSERT INTO review_assignments (submission_id, round_id, reviewer_id, assigned_by, response_due, review_due)
       VALUES ($1, (SELECT id FROM submission_rounds WHERE submission_id = $1 AND round_number = $2), $3, $4,
               now() + make_interval(days => $5), now() + make_interval(days => $5 + $6))
       RETURNING *, $2::int AS round_number`,
      [s.id, s.current_round, reviewerId, assignedBy, INVITATION_RESPONSE_DAYS, REVIEW_PERIOD_DAYS],
    );
    const assignment = rows[0]!;
    await this.audit.record(
      {
        ...actor,
        action: 'review.invited',
        subjectType: 'submission',
        subjectId: s.id,
        payload: { assignment_id: assignment.public_id, reviewer_id: reviewerId, round: s.current_round, ...payload },
      },
      q,
    );
    return assignment;
  }

  async sendInvitation(a: AssignmentRow, s: SubmissionRow): Promise<void> {
    const section = await this.db.one<{ title: string }>('SELECT title FROM sections WHERE id = $1', [s.section_id]);
    await this.notify.toUser(
      a.reviewer_id,
      'review_invitation',
      (u) =>
        templates.reviewInvitation({
          givenName: u.given_name,
          title: s.title,
          abstract: s.abstract,
          sectionTitle: section?.title ?? '',
          respondBy: a.response_due.toUTCString(),
          reviewDays: REVIEW_PERIOD_DAYS,
          link: this.notify.link(`/reviews/${a.public_id}`),
        }),
      { submissionId: s.id, assignmentId: a.id },
    );
  }

  // ------------------------------------------------- replacement flow

  // An editor withdraws an invitation or an accepted review. The row stays:
  // who was asked, and what became of it, is part of the record.
  async cancel(auth: AuthContext, publicId: string, reason?: string) {
    const a = await this.close(auth, publicId, 'cancelled', ['invited', 'accepted', 'in_progress', 'overdue'], reason);
    await this.notify.toUser(
      a.reviewer_id,
      'review_cancelled',
      (u) => ({
        subject: 'Review no longer needed',
        text:
          `Dear ${u.given_name},\n\nThe editors no longer need your review of the manuscript we invited you to assess. ` +
          `Thank you for your time; there is nothing further for you to do.\n\n—\nAgriome — Journal of Agricultural Biosciences\nThis mailbox is not monitored.`,
      }),
      { submissionId: a.submission_id, assignmentId: a.id },
    );
  }

  async markUnresponsive(auth: AuthContext, publicId: string, reason?: string) {
    await this.close(auth, publicId, 'unresponsive', ['invited', 'accepted', 'in_progress', 'overdue'], reason);
  }

  private async close(
    auth: AuthContext,
    publicId: string,
    status: 'cancelled' | 'unresponsive',
    from: ReviewStatus[],
    reason?: string,
  ): Promise<AssignmentRow> {
    return this.db.tx(async (q) => {
      const a = await this.assignmentForEditor(auth, publicId, q);
      if (!from.includes(a.status)) {
        throw new ConflictException(`This assignment is ${a.status} and cannot be marked ${status}`);
      }
      await q.query('UPDATE review_assignments SET status = $2, closed_reason = $3 WHERE id = $1', [
        a.id,
        status,
        reason ?? null,
      ]);
      await this.audit.record(
        {
          actorId: auth.user.id,
          actorRole: editorialRole(auth),
          action: status === 'cancelled' ? 'review.cancelled' : 'review.marked_unresponsive',
          subjectType: 'submission',
          subjectId: a.submission_id,
          payload: { assignment_id: a.public_id, reviewer_id: a.reviewer_id, previous_status: a.status, reason: reason ?? null },
          meta: auth.meta,
        },
        q,
      );
      return a;
    });
  }

  // Loads an assignment by its public id, checking the editor may act on its
  // submission (section guard).
  async assignmentForEditor(auth: AuthContext, publicId: string, q: Queryable = this.db): Promise<AssignmentRow> {
    const a = await this.db.one<AssignmentRow>(
      `SELECT a.*, r.round_number FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
        WHERE a.public_id = $1 FOR UPDATE OF a`,
      [publicId],
      q,
    );
    if (!a) throw new NotFoundException('No such assignment');
    await this.access.asEditor(auth, a.submission_id, q);
    return a;
  }
}
