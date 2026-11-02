import { Controller, ForbiddenException, Get, Injectable, Param } from '@nestjs/common';
import { roleNameSchema, type RoleName } from '@jbi/shared';
import { type AuthContext, editorSections, hasRole } from '../auth/auth-context';
import { Auth } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { Database } from '../db/database';
import { SettingsService } from '../settings/settings.service';

const DASHBOARD_ROLES = ['author', 'reviewer', 'section_editor', 'editor_in_chief', 'journal_manager'] as const;
type DashboardRole = (typeof DASHBOARD_ROLES)[number];

// Role dashboards (/journal). Each is scoped exactly as the workflow routes
// are: an author sees their own submissions, a reviewer their own
// assignments, a section editor their sections (plus anything they handle),
// the EiC and Journal Manager everything — and none of them sees a paper they
// wrote from the editorial side.
@Injectable()
export class DashboardService {
  constructor(
    private readonly db: Database,
    private readonly settings: SettingsService,
  ) {}

  available(auth: AuthContext): DashboardRole[] {
    return DASHBOARD_ROLES.filter((r) => hasRole(auth, r));
  }

  async author(auth: AuthContext) {
    const { rows: submissions } = await this.db.query(
      `SELECT s.id, s.reference, s.title, s.stage, s.updated_at, s.submitted_at, sec.title AS section_title
         FROM submissions s JOIN sections sec ON sec.id = s.section_id
        WHERE s.submitter_id = $1 AND s.journal_id = $2
          -- an admin who entered an article by hand is not its author
          AND NOT EXISTS (SELECT 1 FROM articles m WHERE m.submission_id = s.id AND m.entered_manually)
        ORDER BY s.updated_at DESC`,
      [auth.user.id, auth.journalId],
    );
    const needsAction = (submissions as { stage: string }[]).filter((s) =>
      ['incomplete', 'revision_requested', 'copyediting', 'proofreading'].includes(s.stage),
    );
    return { role: 'author', submissions, needs_action: needsAction, counts: countBy(submissions, 'stage') };
  }

  async reviewer(auth: AuthContext) {
    const { rows } = await this.db.query<{ status: string }>(
      `SELECT a.public_id AS id, a.status, r.round_number, a.response_due, a.review_due, a.completed_at, s.title
         FROM review_assignments a
         JOIN submission_rounds r ON r.id = a.round_id
         JOIN submissions s ON s.id = a.submission_id
        WHERE a.reviewer_id = $1 AND a.journal_id = $2
        ORDER BY CASE WHEN a.status IN ('invited','accepted','in_progress','overdue') THEN 0 ELSE 1 END,
                 coalesce(CASE WHEN a.status = 'invited' THEN a.response_due END, a.review_due)`,
      [auth.user.id, auth.journalId],
    );
    const open = rows.filter((a) => ['invited', 'accepted', 'in_progress', 'overdue'].includes(a.status));
    return {
      role: 'reviewer',
      open,
      completed: rows.filter((a) => a.status === 'submitted').slice(0, 20),
      counts: { invited: count(rows, 'invited'), in_hand: open.length, overdue: count(rows, 'overdue'), completed: count(rows, 'submitted') },
    };
  }

  // A section editor's view; with journalWide = true, the EiC's and Journal
  // Manager's view of everything.
  async editor(auth: AuthContext, role: 'section_editor' | 'editor_in_chief' | 'journal_manager') {
    const journalWide = role !== 'section_editor';
    // Each statement names the journal itself ($6), where the lint can see it.
    const scope = `($1 OR s.section_id = ANY($2::int[]) OR s.handling_editor_id = $3)
      AND s.stage <> 'incomplete'
      AND s.submitter_id <> $3
      AND NOT EXISTS (SELECT 1 FROM contributors c WHERE c.submission_id = s.id AND c.journal_id = s.journal_id
                       AND (c.user_id = $3 OR c.orcid = $4 OR c.email = $5))`;
    const args = [journalWide, editorSections(auth), auth.user.id, auth.user.orcid, auth.user.email, auth.journalId];

    const { rows: byStage } = await this.db.query<{ section: string; stage: string; n: number }>(
      `SELECT sec.title AS section, s.stage::text AS stage, count(*)::int AS n
         FROM submissions s JOIN sections sec ON sec.id = s.section_id
        WHERE s.journal_id = $6 AND ${scope} GROUP BY sec.title, sec.sort_order, s.stage ORDER BY sec.sort_order, s.stage`,
      args,
    );
    const { rows: attention } = await this.db.query(
      `SELECT s.id, s.reference, s.title, s.stage, sec.title AS section,
              (SELECT count(*)::int FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
                WHERE a.submission_id = s.id AND r.round_number = s.current_round AND a.status = 'submitted') AS reports,
              (SELECT count(*)::int FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
                WHERE a.submission_id = s.id AND r.round_number = s.current_round
                  AND a.status IN ('invited','accepted','in_progress','overdue')) AS open_reviews,
              (SELECT count(*)::int FROM review_assignments a
                WHERE a.submission_id = s.id AND (a.status = 'overdue' OR (a.status = 'invited' AND a.response_due < now()))) AS overdue,
              CASE
                WHEN s.stage IN ('submitted', 'with_editor', 'screening') THEN 'Awaiting screening'
                WHEN s.stage = 'under_review' AND (SELECT count(*) FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
                     WHERE a.submission_id = s.id AND r.round_number = s.current_round AND a.status = 'submitted') >= $7
                  THEN 'Reports in: ready for a decision'
                WHEN s.stage = 'under_review' AND (SELECT count(*) FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
                     WHERE a.submission_id = s.id AND r.round_number = s.current_round
                       AND a.status IN ('invited','accepted','in_progress','overdue','submitted')) < $7
                  THEN 'Needs reviewers'
                WHEN EXISTS (SELECT 1 FROM review_assignments a WHERE a.submission_id = s.id
                       AND (a.status = 'overdue' OR (a.status = 'invited' AND a.response_due < now())))
                  THEN 'Reviewer overdue'
                WHEN s.stage = 'accepted' THEN 'Accepted: start production'
              END AS reason
         FROM submissions s JOIN sections sec ON sec.id = s.section_id
        WHERE s.journal_id = $6 AND ${scope} AND s.frozen_at IS NULL
          AND s.stage IN ('submitted', 'with_editor', 'screening', 'under_review', 'accepted')
        ORDER BY s.submitted_at`,
      [...args, await this.settings.number(auth.journalId, 'required_reports', 2)],
    );
    const result: Record<string, unknown> = {
      role,
      stage_counts: byStage,
      totals: byStage.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.stage]: (acc[r.stage] ?? 0) + r.n }), {}),
      attention: (attention as { reason: string | null }[]).filter((a) => a.reason !== null),
    };
    if (journalWide) {
      const { rows: issues } = await this.db.query(
        `SELECT i.public_id AS id, i.volume, i.number, i.year, i.status, i.scheduled_for::text,
                (SELECT count(*)::int FROM articles a JOIN submissions s ON s.id = a.submission_id
                  WHERE a.issue_id = i.id AND a.kind = 'article' AND s.article_type = 'research_article') AS research_articles
           FROM issues i WHERE i.journal_id = $1 AND i.status <> 'published' ORDER BY i.scheduled_for`,
        [auth.journalId],
      );
      const year = new Date().getUTCFullYear();
      const inHouse = await this.db.one<{ accepted: number; in_house: number }>(
        `SELECT count(*)::int AS accepted, count(*) FILTER (WHERE is_in_house)::int AS in_house
           FROM submissions WHERE journal_id = $2 AND accepted_at IS NOT NULL AND extract(year FROM accepted_at) = $1`,
        [year, auth.journalId],
      );
      result.upcoming_issues = issues;
      result.minimum_research_articles = await this.settings.number(auth.journalId, 'issue_min_research_articles', 5);
      result.in_house = { year, ...inHouse, cap_percent: await this.settings.number(auth.journalId, 'in_house_cap_percent', 10) };
    }
    return result;
  }
}

function count(rows: { status: string }[], status: string): number {
  return rows.filter((r) => r.status === status).length;
}

function countBy(rows: Record<string, unknown>[], key: string): Record<string, number> {
  return rows.reduce<Record<string, number>>((acc, r) => {
    const k = String(r[key]);
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});
}

@Controller('journal')
export class DashboardController {
  constructor(private readonly dashboards: DashboardService) {}

  // The roles this user has a dashboard for; the web uses it for the switcher.
  @Get('roles')
  roles(@Auth() auth: AuthContext) {
    return this.dashboards.available(auth);
  }

  // A dashboard is served only for a role the user holds (403 otherwise).
  @Get('dashboard/:role')
  dashboard(@Auth() auth: AuthContext, @Param('role', new ZodPipe(roleNameSchema)) role: RoleName) {
    if (!(DASHBOARD_ROLES as readonly string[]).includes(role) || !hasRole(auth, role)) {
      throw new ForbiddenException('You do not hold that role');
    }
    switch (role as DashboardRole) {
      case 'author':
        return this.dashboards.author(auth);
      case 'reviewer':
        return this.dashboards.reviewer(auth);
      default:
        return this.dashboards.editor(auth, role as 'section_editor' | 'editor_in_chief' | 'journal_manager');
    }
  }
}
