import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@agriome/shared';
import { API_ENV } from '../config';
import { Database } from '../db/database';
import { MailerService } from './mailer.service';
import * as templates from './templates';

// Workflow notifications. Resolves who should hear about an event and sends
// through MailerService (which fixes From and forbids Reply-To).
@Injectable()
export class NotifyService {
  constructor(
    private readonly db: Database,
    private readonly mailer: MailerService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  link(path: string): string {
    return `${this.env.WEB_URL}${path}`;
  }

  // Section editors of the section plus the Editor-in-Chief, excluding anyone
  // who is an author of the submission.
  async editorsOf(submissionId: string): Promise<{ email: string; given_name: string }[]> {
    const { rows } = await this.db.query<{ email: string; given_name: string }>(
      `SELECT DISTINCT u.email, u.given_name
         FROM submissions s
         JOIN user_roles r ON (r.role = 'section_editor' AND r.section_id = s.section_id)
                           OR r.role = 'editor_in_chief'
         JOIN users u ON u.id = r.user_id AND u.is_active
        WHERE s.id = $1
          AND u.id <> s.submitter_id
          AND NOT EXISTS (SELECT 1 FROM contributors c
                           WHERE c.submission_id = s.id
                             AND (c.user_id = u.id OR c.orcid = u.orcid OR c.email = u.email))`,
      [submissionId],
    );
    return rows;
  }

  async toEditors(submissionId: string, reference: string, event: string, detail?: string): Promise<void> {
    for (const editor of await this.editorsOf(submissionId)) {
      const mail = templates.editorNotice({
        reference,
        event,
        detail,
        link: this.link(`/editorial/submissions/${submissionId}`),
      });
      await this.mailer.send({ template: 'editor_notice', to: editor.email, submissionId, ...mail });
    }
  }

  async toEmail(
    email: string,
    template: string,
    rendered: templates.Rendered,
    refs: { submissionId?: string; assignmentId?: string } = {},
  ): Promise<void> {
    await this.mailer.send({ template, to: email, ...rendered, ...refs });
  }

  async toUser(
    userId: string,
    template: string,
    render: (user: { given_name: string; email: string }) => templates.Rendered,
    refs: { submissionId?: string; assignmentId?: string } = {},
  ): Promise<void> {
    const user = await this.db.one<{ given_name: string; email: string }>(
      'SELECT given_name, email FROM users WHERE id = $1',
      [userId],
    );
    if (!user) return;
    await this.mailer.send({ template, to: user.email, ...render(user), ...refs });
  }
}
