import Link from 'next/link';
import { AdminAction } from '@/components/admin-action';
import { Badge, Card, Table, formatDate, label } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Config {
  sections: { id: number; slug: string; title: string; abbreviation: string; scope: string; accepts_submissions: boolean; sort_order: number }[];
  article_types: { article_type: string; label: string; min_words: number | null; max_words: number | null; abstract_words: number; notes: string | null }[];
  review_form: { field: string; label: string; help_text: string }[];
  settings: {
    key: string;
    kind: 'text' | 'issn' | 'number' | 'flag' | 'choice';
    label: string;
    min?: number;
    max?: number;
    options?: string[];
    group?: 'site';
    value: string | number | boolean | null;
  }[];
  templates: { key: string; kind: 'email' | 'letter'; description: string; variables: string[]; subject: string; body: string; overridden: boolean; updated_at: string | null }[];
  pages: { slug: string; kind: string; title: string; body_markdown: string; updated_at: string }[];
}

const TABS = ['settings', 'sections', 'article-types', 'review-form', 'templates', 'pages'] as const;

export default async function AdminConfigPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = ((await searchParams).tab ?? 'settings') as (typeof TABS)[number];
  const c = await load<Config>('/admin/config');
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Configuration</h1>
      <p className="text-sm text-muted">
        Sections, article types, the review form and the thresholds are approved by the Editor-in-Chief; change them
        only on his instruction. Values HEC and DOAJ require (two reports, five research articles per issue, 10%
        in-house) can be made stricter, never laxer.
      </p>
      <nav className="flex flex-wrap gap-4 font-sans text-sm">
        {TABS.map((t) => (
          <Link key={t} href={`?tab=${t}`} className={t === tab ? 'font-semibold' : ''}>
            {label(t.replace('-', '_'))}
          </Link>
        ))}
      </nav>

      {tab === 'settings' && (
        <Table head={['Setting', 'Value', '']}>
          {[...c.settings.filter((s) => s.group === 'site'), ...c.settings.filter((s) => s.group !== 'site')].map((s) => (
            <tr key={s.key} className="border-b border-stone align-top">
              <td className="px-2 py-1">
                {s.group === 'site' && <div className="text-xs text-muted">Site</div>}
                {s.label}
                {s.min !== undefined && <div className="text-xs text-muted">Allowed {s.min}–{s.max}</div>}
              </td>
              <td className="px-2 py-1 font-mono text-sm">{String(s.value ?? '')}</td>
              <td className="px-2 py-1">
                <AdminAction
                  label="Change"
                  method="PUT"
                  path={`/admin/config/settings/${s.key}`}
                  fields={[
                    s.kind === 'number'
                      ? { name: 'value', label: s.label, type: 'number', defaultValue: Number(s.value) }
                      : s.kind === 'flag'
                        ? { name: 'value', label: s.label, type: 'checkbox', defaultValue: s.value === true }
                        : s.kind === 'choice'
                          ? { name: 'value', label: s.label, type: 'select', options: (s.options ?? []).map((o) => ({ value: o, label: label(o) })), defaultValue: String(s.value ?? '') }
                          : { name: 'value', label: s.label, type: 'text', defaultValue: String(s.value ?? '') },
                  ]}
                />
              </td>
            </tr>
          ))}
        </Table>
      )}

      {tab === 'sections' && (
        <div className="space-y-3">
          {c.sections.map((s) => (
            <Card key={s.id} title={`${s.title} (${s.abbreviation})`}>
              <p className="text-sm">{s.scope}</p>
              <p className="font-sans text-xs">{s.accepts_submissions ? 'Accepting submissions' : 'Closed to submissions'}</p>
              <AdminAction
                label="Edit section"
                method="PATCH"
                path={`/admin/config/sections/${s.id}`}
                fields={[
                  { name: 'title', label: 'Title', type: 'text', defaultValue: s.title },
                  { name: 'abbreviation', label: 'Abbreviation', type: 'text', defaultValue: s.abbreviation },
                  { name: 'scope', label: 'Scope', type: 'textarea', defaultValue: s.scope },
                  { name: 'accepts_submissions', label: 'Accepting submissions', type: 'checkbox', defaultValue: s.accepts_submissions },
                  { name: 'sort_order', label: 'Order', type: 'number', defaultValue: s.sort_order },
                ]}
              />
            </Card>
          ))}
          <AdminAction
            label="Add a section"
            path="/admin/config/sections"
            fields={[
              { name: 'slug', label: 'Slug (a-z, 0-9, -)', type: 'text', required: true },
              { name: 'title', label: 'Title', type: 'text', required: true },
              { name: 'abbreviation', label: 'Abbreviation', type: 'text', required: true },
              { name: 'scope', label: 'Scope', type: 'textarea', required: true },
            ]}
          />
        </div>
      )}

      {tab === 'article-types' && (
        <Table head={['Type', 'Words', 'Abstract', 'Notes', '']}>
          {c.article_types.map((t) => (
            <tr key={t.article_type} className="border-b border-stone align-top">
              <td className="px-2 py-1">{t.label}</td>
              <td className="px-2 py-1">
                {t.min_words ?? '—'}–{t.max_words ?? '—'}
              </td>
              <td className="px-2 py-1">{t.abstract_words}</td>
              <td className="px-2 py-1 text-sm">{t.notes}</td>
              <td className="px-2 py-1">
                <AdminAction
                  label="Edit"
                  method="PATCH"
                  path={`/admin/config/article-types/${t.article_type}`}
                  fields={[
                    { name: 'label', label: 'Label', type: 'text', defaultValue: t.label },
                    { name: 'min_words', label: 'Minimum words', type: 'number', defaultValue: t.min_words, nullable: true },
                    { name: 'max_words', label: 'Maximum words', type: 'number', defaultValue: t.max_words, nullable: true },
                    { name: 'abstract_words', label: 'Abstract word limit', type: 'number', defaultValue: t.abstract_words },
                    { name: 'notes', label: 'Notes', type: 'text', defaultValue: t.notes ?? '' },
                  ]}
                />
              </td>
            </tr>
          ))}
        </Table>
      )}

      {tab === 'review-form' && (
        <div className="space-y-3">
          <p className="text-sm">The fields themselves are fixed (changing them needs a migration); their wording can be edited.</p>
          {c.review_form.map((f) => (
            <Card key={f.field} title={f.label}>
              <p className="text-sm text-muted">{f.help_text || '—'}</p>
              <AdminAction
                label="Edit wording"
                method="PATCH"
                path={`/admin/config/review-form/${f.field}`}
                fields={[
                  { name: 'label', label: 'Label', type: 'text', defaultValue: f.label },
                  { name: 'help_text', label: 'Guidance for reviewers', type: 'textarea', defaultValue: f.help_text },
                ]}
              />
            </Card>
          ))}
        </div>
      )}

      {tab === 'templates' && (
        <div className="space-y-3">
          {c.templates.map((t) => (
            <Card key={t.key} title={t.key}>
              <p className="text-sm">
                {t.description} {t.overridden && <Badge>edited {formatDate(t.updated_at)}</Badge>}
              </p>
              <p className="font-sans text-xs text-muted">Placeholders: {t.variables.map((v) => `{{${v}}}`).join(' ')}</p>
              {t.subject && <p className="font-sans text-sm">Subject: {t.subject}</p>}
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-paper p-2 font-sans text-xs">{t.body}</pre>
              <div className="flex flex-wrap gap-2">
                <AdminAction
                  label="Edit"
                  method="PUT"
                  path={`/admin/config/templates/${t.key}`}
                  fields={[
                    { name: 'subject', label: 'Subject', type: 'text', defaultValue: t.subject },
                    { name: 'body', label: 'Body', type: 'textarea', defaultValue: t.body },
                  ]}
                />
                {t.overridden && <AdminAction label="Restore default" method="DELETE" path={`/admin/config/templates/${t.key}`} />}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === 'pages' && (
        <div className="space-y-3">
          {c.pages.map((p) => (
            <Card key={p.slug} title={`${p.title} (${p.kind})`}>
              <p className="font-sans text-xs text-muted">
                {p.kind === 'policy' ? `/policies/${p.slug}` : p.slug} · updated {formatDate(p.updated_at)}
              </p>
              <AdminAction
                label="Edit markdown"
                method="PUT"
                path={`/admin/config/pages/${p.slug}`}
                fields={[
                  { name: 'title', label: 'Title', type: 'text', defaultValue: p.title },
                  { name: 'body_markdown', label: 'Body (markdown)', type: 'textarea', defaultValue: p.body_markdown },
                ]}
              />
            </Card>
          ))}
          <AdminAction
            label="Add a page"
            path="/admin/config/pages"
            fields={[
              { name: 'slug', label: 'Slug', type: 'text', required: true },
              { name: 'kind', label: 'Kind', type: 'select', options: [{ value: 'policy', label: 'Policy' }, { value: 'page', label: 'Page' }] },
              { name: 'title', label: 'Title', type: 'text', required: true },
              { name: 'body_markdown', label: 'Body (markdown)', type: 'textarea', required: true },
            ]}
          />
        </div>
      )}
    </section>
  );
}
