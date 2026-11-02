import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Database } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { SettingsService } from '../settings/settings.service';
import { JournalsService } from '../tenancy/tenancy';

export const COUNTDOWN_WEEKS = [6, 4, 2] as const;
const DAY = 24 * 60 * 60 * 1000;

interface IssueRow {
  id: number;
  public_id: string;
  volume: number;
  number: number;
  year: number;
  scheduled_for: string;
  research_articles: number;
}

// Issue countdown (DELIVERY_PLAN 3): an issue due within 6, 4 or 2 weeks
// that has fewer research articles than the minimum gets an alert row per
// threshold crossed, and the Editor-in-Chief and Journal Managers get one
// email per run naming the nearest threshold. HEC fails a journal that
// misses an issue; this is the early warning. Idempotent: the alert table's
// unique key means each threshold alerts once.
@Injectable()
export class IssueCountdownService {
  private readonly logger = new Logger(IssueCountdownService.name);

  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly settings: SettingsService,
    private readonly journals: JournalsService,
  ) {}

  // Every open journal in turn (the scheduler's entry point).
  async runAll(now: Date = new Date()): Promise<{ issue: string; weeks: number }[]> {
    const sent: { issue: string; weeks: number }[] = [];
    for (const journalId of await this.journals.openJournalIds()) sent.push(...(await this.run(journalId, now)));
    return sent;
  }

  async run(journalId: string, now: Date = new Date()): Promise<{ issue: string; weeks: number }[]> {
    const minimum = await this.settings.number(journalId, 'issue_min_research_articles', 5);
    const { rows: issues } = await this.db.query<IssueRow>(
      `SELECT i.id, i.public_id, i.volume, i.number, i.year, i.scheduled_for::text,
              (SELECT count(*)::int FROM articles a JOIN submissions s ON s.id = a.submission_id
                WHERE a.issue_id = i.id AND a.kind = 'article' AND s.article_type = 'research_article') AS research_articles
         FROM issues i
        WHERE i.journal_id = $2 AND i.status <> 'published' AND i.scheduled_for >= $1::date`,
      [now.toISOString().slice(0, 10), journalId],
    );

    const sent: { issue: string; weeks: number }[] = [];
    for (const issue of issues) {
      if (issue.research_articles >= minimum) continue;
      const daysLeft = (Date.parse(`${issue.scheduled_for}T00:00:00Z`) - now.getTime()) / DAY;
      const crossed = COUNTDOWN_WEEKS.filter((w) => daysLeft <= w * 7);
      if (crossed.length === 0) continue;

      const fresh: number[] = [];
      for (const weeks of crossed) {
        const { rowCount } = await this.db.query(
          `INSERT INTO issue_alerts (journal_id, issue_id, weeks_out, research_articles, minimum)
           VALUES ($5, $1, $2, $3, $4) ON CONFLICT (issue_id, weeks_out) DO NOTHING`,
          [issue.id, weeks, issue.research_articles, minimum, journalId],
        );
        if (rowCount) fresh.push(weeks);
      }
      if (fresh.length === 0) continue;

      const weeks = Math.min(...fresh);
      const label = `Vol. ${issue.volume}, No. ${issue.number} (${issue.year})`;
      await this.audit.record({
        journalId,
        actorId: null,
        action: 'issue.countdown_alert',
        subjectType: 'issue',
        subjectId: issue.public_id,
        payload: { weeks_out: weeks, research_articles: issue.research_articles, minimum, thresholds_recorded: fresh },
      });
      const { rows: recipients } = await this.db.query<{ email: string }>(
        `SELECT DISTINCT u.email FROM users u JOIN user_roles r ON r.user_id = u.id
          WHERE u.is_active AND r.journal_id = $1 AND r.role IN ('editor_in_chief', 'journal_manager')`,
        [journalId],
      );
      const link = await this.notify.link(journalId, `/admin/issues/${issue.public_id}`);
      for (const r of recipients) {
        await this.notify.email(journalId, r.email, 'issue_countdown', {
          issue: label,
          scheduled_for: issue.scheduled_for,
          weeks,
          count: issue.research_articles,
          minimum,
          link,
        });
      }
      sent.push({ issue: issue.public_id, weeks });
      this.logger.warn(`issue ${label} is short (${issue.research_articles}/${minimum}) with ${weeks} weeks to go`);
    }
    return sent;
  }
}
