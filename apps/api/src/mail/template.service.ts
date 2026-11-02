import { Injectable } from '@nestjs/common';
import { Database } from '../db/database';
import { JournalsService } from '../tenancy/tenancy';
import { fill, SIGNATURE, TEMPLATES, type Rendered, type TemplateKey, type TemplateVars } from './templates';

// Renders a template: the journal admin's override if there is one, the
// platform default otherwise (Phase 9: overrides are per journal). Emails
// get the standard signature; letters do not. The journal's name, short code
// and domain are always available as {{journal}}, {{journal_short}} and
// {{site}}.
@Injectable()
export class TemplateService {
  constructor(
    private readonly db: Database,
    private readonly journals: JournalsService,
  ) {}

  async source(journalId: string, key: TemplateKey): Promise<{ subject: string; body: string; overridden: boolean }> {
    const row = await this.db.one<{ subject: string; body: string }>(
      'SELECT subject, body FROM email_templates WHERE journal_id = $1 AND key = $2',
      [journalId, key],
    );
    const def = TEMPLATES[key];
    return row ? { ...row, overridden: true } : { subject: def.subject, body: def.body, overridden: false };
  }

  async render(journalId: string, key: TemplateKey, vars: TemplateVars): Promise<Rendered> {
    const journal = await this.journals.byId(journalId);
    const all: TemplateVars = { journal: journal.name, journal_short: journal.short_code, site: journal.primary_domain, ...vars };
    const { subject, body } = await this.source(journalId, key);
    const text = fill(body, all);
    return {
      subject: fill(subject, all),
      text: TEMPLATES[key].kind === 'email' ? `${text}\n\n${fill(SIGNATURE, all)}` : text,
    };
  }

  async letter(journalId: string, key: TemplateKey, vars: TemplateVars): Promise<string> {
    return (await this.render(journalId, key, vars)).text;
  }

  async list(journalId: string) {
    const { rows } = await this.db.query<{ key: string; subject: string; body: string; updated_at: Date }>(
      'SELECT key, subject, body, updated_at FROM email_templates WHERE journal_id = $1',
      [journalId],
    );
    const overrides = new Map(rows.map((r) => [r.key, r]));
    return (Object.keys(TEMPLATES) as TemplateKey[]).map((key) => {
      const def = TEMPLATES[key];
      const o = overrides.get(key);
      return {
        key,
        kind: def.kind,
        description: def.description,
        variables: def.variables,
        subject: o?.subject ?? def.subject,
        body: o?.body ?? def.body,
        default_subject: def.subject,
        default_body: def.body,
        overridden: o !== undefined,
        updated_at: o?.updated_at ?? null,
      };
    });
  }
}
