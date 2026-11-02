import { Injectable } from '@nestjs/common';
import { Database } from '../db/database';
import { JournalsService } from '../tenancy/tenancy';
import { MailerService } from './mailer.service';
import { TemplateService } from './template.service';
import type { TemplateKey, TemplateVars } from './templates';

export interface MailRefs {
  submissionId?: string;
  assignmentId?: string;
}

// Workflow notifications. Resolves who should hear about an event, renders
// the (possibly admin-edited) template, and sends through MailerService,
// which fixes From and forbids Reply-To. Every message is sent for one
// journal (Phase 9): its templates, its From name and its links.
@Injectable()
export class NotifyService {
  constructor(
    private readonly db: Database,
    private readonly mailer: MailerService,
    private readonly templates: TemplateService,
    private readonly journals: JournalsService,
  ) {}

  // A link into the journal's own site.
  async link(journalId: string, path: string): Promise<string> {
    return this.journals.link(await this.journals.byId(journalId), path);
  }

  async email(journalId: string, to: string, key: TemplateKey, vars: TemplateVars, refs: MailRefs = {}): Promise<void> {
    const rendered = await this.templates.render(journalId, key, vars);
    await this.mailer.send(journalId, { template: key, to, ...rendered, ...refs });
  }

  // To a user by id; `vars` may use the user's given name and email.
  async user(
    journalId: string,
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
    await this.email(journalId, user.email, key, { given_name: user.given_name, ...vars(user) }, refs);
  }

  // Section editors of the section, the handling editor and the
  // Editor-in-Chief of the submission's journal, excluding anyone who is an
  // author of the submission.
  async editorsOf(journalId: string, submissionId: string): Promise<{ email: string; given_name: string }[]> {
    const { rows } = await this.db.query<{ email: string; given_name: string }>(
      `SELECT DISTINCT u.email, u.given_name
         FROM submissions s
         JOIN users u ON u.is_active AND (
              u.id = s.handling_editor_id
           OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.journal_id = s.journal_id
                       AND ((r.role = 'section_editor' AND r.section_id = s.section_id) OR r.role = 'editor_in_chief')))
        WHERE s.id = $1 AND s.journal_id = $2
          AND u.id <> s.submitter_id
          AND NOT EXISTS (SELECT 1 FROM contributors c
                           WHERE c.submission_id = s.id AND c.journal_id = s.journal_id
                             AND (c.user_id = u.id OR c.orcid = u.orcid OR c.email = u.email))`,
      [submissionId, journalId],
    );
    return rows;
  }

  async toEditors(journalId: string, submissionId: string, reference: string, event: string, detail?: string): Promise<void> {
    const link = await this.link(journalId, `/editorial/submissions/${submissionId}`);
    for (const editor of await this.editorsOf(journalId, submissionId)) {
      await this.email(journalId, editor.email, 'editor_notice', { reference, event, detail: detail ?? '', link }, { submissionId });
    }
  }
}
