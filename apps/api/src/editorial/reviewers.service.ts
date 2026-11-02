import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  INVITATION_RESPONSE_DAYS,
  REVIEW_PERIOD_DAYS,
  type inviteByEmailSchema,
  type peopleSearchSchema,
  type ReviewStatus,
} from '@jbi/shared';
import type { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { type AuthContext, editorialRole } from '../auth/auth-context';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { AccessService, type SubmissionRow } from '../submissions/access.service';
import { JournalsService } from '../tenancy/tenancy';
import { assertCanInvite, assertNoConflict } from '../workflow/gates';

const CO_AUTHORSHIP_YEARS = 3;

// The set-password link for an account made by invitation; the
// account_created email says 72 hours. A reviewer who misses it uses
// "forgot password".
const INVITED_ACCOUNT_LINK_HOURS = 72;

// People search covers these roles (and anyone willing to review), not every
// account: editors have no business looking up authors' addresses.
const SEARCHABLE_ROLES = ['reviewer', 'section_editor', 'editor_in_chief', 'journal_manager'];

export interface AssignmentRow {
  id: string;
  journal_id: string;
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
  attachment_file_id: string | null;
  attachment_forwarded_at: Date | null;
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
    private readonly settings: SettingsService,
    private readonly authService: AuthService,
    private readonly journals: JournalsService,
  ) {}

  // ------------------------------------------------------------ search

  // Reviewer search by reviewing interests (or name), affiliation and country,
  // with current load. Conflicted reviewers are listed, flagged, and sorted last
  // — the editor sees why they cannot be used. Only this journal's people
  // (Phase 9): its reviewers, and willing reviewers who hold a role on it;
  // load counts this journal's reviews.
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
      expertise: string | null;
      has_reviewer_role: boolean;
      active_load: number;
      completed_last_year: number;
      declined_last_year: number;
      in_this_round: boolean;
    }>(
      `SELECT u.id, u.given_name, u.family_name, u.email, u.affiliation, u.country, u.reviewing_interests, u.expertise,
              EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.journal_id = $6 AND r.role = 'reviewer') AS has_reviewer_role,
              (SELECT count(*)::int FROM review_assignments a
                WHERE a.reviewer_id = u.id AND a.journal_id = $6 AND a.status IN ('invited','accepted','in_progress','overdue')) AS active_load,
              (SELECT count(*)::int FROM review_assignments a
                WHERE a.reviewer_id = u.id AND a.journal_id = $6 AND a.status = 'submitted'
                  AND a.completed_at > now() - interval '1 year') AS completed_last_year,
              (SELECT count(*)::int FROM review_assignments a
                WHERE a.reviewer_id = u.id AND a.journal_id = $6 AND a.status IN ('declined','unresponsive')
                  AND a.invited_at > now() - interval '1 year') AS declined_last_year,
              EXISTS (SELECT 1 FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
                       WHERE a.reviewer_id = u.id AND a.submission_id = $1 AND a.journal_id = $6 AND r.round_number = $2) AS in_this_round
         FROM users u
        WHERE u.is_active
          -- reviewers, and people who said at registration they are willing
          AND (EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.journal_id = $6 AND r.role = 'reviewer')
               OR (u.wants_review AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.journal_id = $6)))
          AND ($3::text IS NULL
               OR EXISTS (SELECT 1 FROM unnest(u.reviewing_interests) i WHERE i ILIKE '%' || $3 || '%')
               OR u.expertise ILIKE '%' || $3 || '%'
               OR (u.given_name || ' ' || u.family_name) ILIKE '%' || $3 || '%')
          AND ($4::text IS NULL OR u.country = upper($4))
          AND ($5::text IS NULL OR u.affiliation ILIKE '%' || $5 || '%')
        LIMIT 200`,
      [s.id, s.current_round, params.q || null, params.country || null, params.affiliation || null, auth.journalId],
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
  // on a submission to this journal in the last three years.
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
    }>('SELECT given_name, family_name, affiliation, user_id, orcid, email FROM contributors WHERE submission_id = $1 AND journal_id = $2', [
      s.id,
      s.journal_id,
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
        WHERE other.id <> $1 AND other.journal_id = $6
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
      [s.id, reviewerId, reviewer.orcid, reviewer.email, CO_AUTHORSHIP_YEARS, s.journal_id],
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
      this.access.assertWritable(s);
      assertCanInvite(s.stage);

      const candidate = await this.db.one<{ has_role: boolean; wants_review: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.journal_id = $2 AND r.role = 'reviewer') AS has_role,
                u.wants_review AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.journal_id = $2) AS wants_review
           FROM users u WHERE u.id = $1 AND u.is_active`,
        [reviewerId, auth.journalId],
        q,
      );
      if (!candidate || (!candidate.has_role && !candidate.wants_review)) {
        throw new UnprocessableEntityException('That user is not an active reviewer');
      }
      assertNoConflict(await this.conflicts(reviewerId, s, q));
      if (!candidate.has_role) await this.grantReviewerRole(auth, reviewerId, s.id, q);

      const existing = await this.db.one(
        `SELECT 1 FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
          WHERE a.submission_id = $1 AND a.journal_id = $4 AND r.round_number = $2 AND a.reviewer_id = $3`,
        [s.id, s.current_round, reviewerId, auth.journalId],
        q,
      );
      if (existing) throw new ConflictException('This reviewer has already been invited in this round');

      const assignment = await this.createAssignment(
        s,
        reviewerId,
        auth.user.id,
        { journalId: auth.journalId, actorId: auth.user.id, actorRole: editorialRole(auth), meta: auth.meta },
        q,
      );
      return { assignment, s };
    });
    await this.sendInvitation(assignment, s);
    return { id: assignment.public_id };
  }

  // Invites someone by email (Phase 1R). An existing account is used, and
  // given the reviewer role if it lacks it; otherwise an account is created
  // with the reviewer role only and a set-password link. The conflict check
  // runs before anything is kept: a conflicted invitation leaves no account.
  async inviteByEmail(auth: AuthContext, submissionId: string, body: z.output<typeof inviteByEmailSchema>) {
    const { assignment, s, userId, created } = await this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, submissionId, q, true);
      this.access.assertWritable(s);
      assertCanInvite(s.stage);

      let user = await this.db.one<{ id: string; is_active: boolean }>('SELECT id, is_active FROM users WHERE email = $1', [body.email], q);
      let created = false;
      if (!user) {
        const clash = await this.db.one('SELECT 1 FROM users WHERE orcid = $1', [body.orcid], q);
        if (clash) throw new ConflictException('An account with this ORCID iD exists under another email address; invite that account');
        const { rows } = await q.query<{ id: string; is_active: boolean }>(
          `INSERT INTO users (email, given_name, family_name, affiliation, country, orcid)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, is_active`,
          [body.email, body.given_name, body.family_name, body.affiliation, body.country, body.orcid],
        );
        user = rows[0]!;
        created = true;
        await this.audit.record(
          {
            journalId: auth.journalId,
            actorId: auth.user.id,
            actorRole: editorialRole(auth),
            action: 'user.created_by_invitation',
            subjectType: 'user',
            subjectId: user.id,
            payload: { email: body.email },
            meta: auth.meta,
          },
          q,
        );
      }
      if (!user.is_active) throw new UnprocessableEntityException('That account is suspended');

      const hasRole = await this.db.one(
        `SELECT 1 FROM user_roles WHERE user_id = $1 AND journal_id = $2 AND role = 'reviewer'`,
        [user.id, auth.journalId],
        q,
      );
      assertNoConflict(await this.conflicts(user.id, s, q));
      if (!hasRole) await this.grantReviewerRole(auth, user.id, s.id, q);

      const existing = await this.db.one(
        `SELECT 1 FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
          WHERE a.submission_id = $1 AND a.journal_id = $4 AND r.round_number = $2 AND a.reviewer_id = $3`,
        [s.id, s.current_round, user.id, auth.journalId],
        q,
      );
      if (existing) throw new ConflictException('This reviewer has already been invited in this round');
      const assignment = await this.createAssignment(
        s,
        user.id,
        auth.user.id,
        { journalId: auth.journalId, actorId: auth.user.id, actorRole: editorialRole(auth), meta: auth.meta },
        q,
        { by_email: true, account_created: created },
      );
      return { assignment, s, userId: user.id, created };
    });
    if (created) await this.authService.sendPasswordLink(auth.journalId, userId, 'account_created', INVITED_ACCOUNT_LINK_HOURS);
    await this.sendInvitation(assignment, s);
    return { id: assignment.public_id, account_created: created };
  }

  // Inviting someone to review is what makes them a reviewer: the role is
  // granted by the inviting editor, recorded against the account.
  private async grantReviewerRole(auth: AuthContext, userId: string, submissionId: string, q: Queryable) {
    await this.journals.assertCanAddMember(auth.journalId, userId, q);
    await q.query(`INSERT INTO user_roles (journal_id, user_id, role, granted_by) VALUES ($3, $1, 'reviewer', $2)`, [
      userId,
      auth.user.id,
      auth.journalId,
    ]);
    await this.audit.record(
      {
        journalId: auth.journalId,
        actorId: auth.user.id,
        actorRole: editorialRole(auth),
        action: 'role.granted',
        subjectType: 'user',
        subjectId: userId,
        payload: { role: 'reviewer', via: 'review_invitation', submission_id: submissionId },
        meta: auth.meta,
      },
      q,
    );
  }

  // ------------------------------------------------------------ people

  // Registered reviewers, editors and willing reviewers by role, name,
  // email or expertise, with how many reviews each has open: this journal's
  // people only, with this journal's roles and load.
  async people(journalId: string, params: z.output<typeof peopleSearchSchema>) {
    if (params.role && !SEARCHABLE_ROLES.includes(params.role)) {
      throw new UnprocessableEntityException(`People search covers ${SEARCHABLE_ROLES.join(', ')}`);
    }
    const { rows } = await this.db.query(
      `SELECT u.id, u.title, u.given_name, u.family_name, u.email, u.affiliation, u.country, u.expertise,
              coalesce(u.reviewing_interests, '{}') AS reviewing_interests, u.wants_review,
              coalesce(array_agg(DISTINCT r.role::text) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles,
              (SELECT count(*)::int FROM review_assignments a
                WHERE a.reviewer_id = u.id AND a.journal_id = $4 AND a.status IN ('invited','accepted','in_progress','overdue')) AS active_load
         FROM users u JOIN user_roles r ON r.user_id = u.id AND r.journal_id = $4
        WHERE u.is_active AND u.merged_into_id IS NULL
          AND (EXISTS (SELECT 1 FROM user_roles x WHERE x.user_id = u.id AND x.journal_id = $4 AND x.role::text = ANY($3::text[]))
               OR u.wants_review)
          AND ($1::text IS NULL
               OR EXISTS (SELECT 1 FROM user_roles x WHERE x.user_id = u.id AND x.journal_id = $4 AND x.role::text = $1)
               OR ($1 = 'reviewer' AND u.wants_review))
          AND ($2::text IS NULL
               OR (u.given_name || ' ' || u.family_name) ILIKE '%' || $2 || '%'
               OR u.email ILIKE '%' || $2 || '%'
               OR u.expertise ILIKE '%' || $2 || '%'
               OR EXISTS (SELECT 1 FROM unnest(u.reviewing_interests) i WHERE i ILIKE '%' || $2 || '%'))
        GROUP BY u.id
        ORDER BY active_load, u.family_name, u.given_name
        LIMIT 50`,
      [params.role ?? null, params.q || null, SEARCHABLE_ROLES, journalId],
    );
    return rows;
  }

  // Shared with automatic re-invitation on resubmission, where the actor is
  // the system (actorId null) and the assignment stays in the name of the
  // editor who made the original one.
  async createAssignment(
    s: SubmissionRow,
    reviewerId: string,
    assignedBy: string,
    actor: Pick<AuditEvent, 'journalId' | 'actorId' | 'actorRole' | 'meta'>,
    q: Queryable,
    payload: Record<string, unknown> = {},
  ) {
    const respondDays = await this.settings.number(s.journal_id, 'invitation_response_days', INVITATION_RESPONSE_DAYS, q);
    const reviewDays = await this.settings.number(s.journal_id, 'review_period_days', REVIEW_PERIOD_DAYS, q);
    const { rows } = await q.query<AssignmentRow>(
      `INSERT INTO review_assignments (journal_id, submission_id, round_id, reviewer_id, assigned_by, response_due, review_due)
       VALUES ($7, $1, (SELECT id FROM submission_rounds WHERE submission_id = $1 AND round_number = $2 AND journal_id = $7), $3, $4,
               now() + make_interval(days => $5), now() + make_interval(days => $5 + $6))
       RETURNING *, $2::int AS round_number`,
      [s.id, s.current_round, reviewerId, assignedBy, respondDays, reviewDays, s.journal_id],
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
    const section = await this.db.one<{ title: string }>('SELECT title FROM sections WHERE id = $1 AND journal_id = $2', [
      s.section_id,
      s.journal_id,
    ]);
    const reviewDays = await this.settings.number(s.journal_id, 'review_period_days', REVIEW_PERIOD_DAYS);
    const link = await this.notify.link(s.journal_id, `/reviews/${a.public_id}`);
    await this.notify.user(
      s.journal_id,
      a.reviewer_id,
      'review_invitation',
      () => ({
        title: s.title,
        abstract: s.abstract,
        section: section?.title ?? '',
        respond_by: a.response_due.toUTCString(),
        review_days: reviewDays,
        link,
      }),
      { submissionId: s.id, assignmentId: a.id },
    );
  }

  // ------------------------------------------------- replacement flow

  // An editor withdraws an invitation or an accepted review. The row stays:
  // who was asked, and what became of it, is part of the record.
  async cancel(auth: AuthContext, publicId: string, reason?: string) {
    const a = await this.close(auth, publicId, 'cancelled', ['invited', 'accepted', 'in_progress', 'overdue'], reason);
    await this.notify.user(auth.journalId, a.reviewer_id, 'review_cancelled', () => ({}), {
      submissionId: a.submission_id,
      assignmentId: a.id,
    });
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
      await q.query('UPDATE review_assignments SET status = $2, closed_reason = $3 WHERE id = $1 AND journal_id = $4', [
        a.id,
        status,
        reason ?? null,
        auth.journalId,
      ]);
      await this.audit.record(
        {
          journalId: auth.journalId,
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
        WHERE a.public_id = $1 AND a.journal_id = $2 FOR UPDATE OF a`,
      [publicId, auth.journalId],
      q,
    );
    if (!a) throw new NotFoundException('No such assignment');
    this.access.assertWritable(await this.access.asEditor(auth, a.submission_id, q));
    return a;
  }
}
