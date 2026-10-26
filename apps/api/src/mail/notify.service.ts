import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@agriome/shared';
import { API_ENV } from '../config';
import { Database } from '../db/database';
import { MailerService } from './mailer.service';
import { TemplateService } from './template.service';
import type { TemplateKey, TemplateVars } from './templates';

export interface MailRefs {
  submissionId?: string;
  assignmentId?: string;
}

// Workflow notifications. Resolves who should hear about an event, renders
// the (possibly admin-edited) template, and sends through MailerService,
// which fixes From and forbids Reply-To.
@Injectable()
export class NotifyService {
  constructor(
    private readonly db: Database,
    private readonly mailer: MailerService,
    private readonly templates: TemplateService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  link(path: string): string {
    return `${this.env.WEB_URL}${path}`;
  }

  async email(to: string, key: TemplateKey, vars: TemplateVars, refs: MailRefs = {}): Promise<void> {
    const rendered = await this.templates.render(key, vars);
    await this.mailer.send({ template: key, to, ...rendered, ...refs });
  }

  // To a user by id; `vars` may use the user's given name and email.
  async user(
    userId: string,
    key: TemplateKey,
    vars: (u: { given_name: string; email: string }) => TemplateVars,
    refs: MailRefs = {},
  ): Promise<void> {
    const user = await this.db.one<{ given_name: string; email: string }>(
      'SELECT given_name, email FROM users WHERE id = $1',
      [userId],
    );
    if (!user) return;
    await this.email(user.email, key, { given_name: user.given_name, ...vars(user) }, refs);
  }

  // Section editors of the section, the handling editor and the
  // Editor-in-Chief, excluding anyone who is an author of the submission.
  async editorsOf(submissionId: string): Promise<{ email: string; given_name: string }[]> {
    const { rows } = await this.db.query<{ email: string; given_name: string }>(
      `SELECT DISTINCT u.email, u.given_name
         FROM submissions s
         JOIN users u ON u.is_active AND (
              u.id = s.handling_editor_id
           OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id
                       AND ((r.role = 'section_editor' AND r.section_id = s.section_id) OR r.role = 'editor_in_chief')))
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
      await this.email(
        editor.email,
        'editor_notice',
        { reference, event, detail: detail ?? '', link: this.link(`/editorial/submissions/${submissionId}`) },
        { submissionId },
      );
    }
  }
}
