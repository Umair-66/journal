import { Injectable } from '@nestjs/common';
import { Database } from '../db/database';
import { fill, SIGNATURE, TEMPLATES, type Rendered, type TemplateKey, type TemplateVars } from './templates';

// Renders a template: the admin's override if there is one, the built-in
// default otherwise. Emails get the standard signature; letters do not.
@Injectable()
export class TemplateService {
  constructor(private readonly db: Database) {}

  async source(key: TemplateKey): Promise<{ subject: string; body: string; overridden: boolean }> {
    const row = await this.db.one<{ subject: string; body: string }>(
      'SELECT subject, body FROM email_templates WHERE key = $1',
      [key],
    );
    const def = TEMPLATES[key];
    return row ? { ...row, overridden: true } : { subject: def.subject, body: def.body, overridden: false };
  }

  async render(key: TemplateKey, vars: TemplateVars): Promise<Rendered> {
    const { subject, body } = await this.source(key);
    const text = fill(body, vars);
    return {
      subject: fill(subject, vars),
      text: TEMPLATES[key].kind === 'email' ? text + SIGNATURE : text,
    };
  }

  async letter(key: TemplateKey, vars: TemplateVars): Promise<string> {
    return (await this.render(key, vars)).text;
  }

  async list() {
    const { rows } = await this.db.query<{ key: string; subject: string; body: string; updated_at: Date }>(
      'SELECT key, subject, body, updated_at FROM email_templates',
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
