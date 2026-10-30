'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  ARTICLE_TYPE_LABELS,
  ARTICLE_TYPES,
  DECLARATION_LABELS,
  manualArticleSchema,
  type ContributorInput,
} from '@agriome/shared';
import { Alert, Button, Card, Field, Input, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/client-api';
import type { Section } from '@/lib/types';
import { useAction } from '@/lib/use-action';

const PUBLISHED_DECLARATIONS = [
  'conflict_statement',
  'funding_statement',
  'data_statement',
  'ethics_approval',
  'biosafety_approval',
  'ai_disclosure',
] as const;

const empty = (): ContributorInput => ({
  given_name: '',
  family_name: '',
  email: '',
  affiliation: '',
  country: null,
  orcid: '',
  is_corresponding: false,
});

// Back-content or an editorial, entered by hand (Phase 1R). It is placed in
// an issue, given its PDF and published through the publish gate like any
// article; the peer-review note stands in for the review record.
export function ManualEntry({ sections }: { sections: Section[] }) {
  const action = useAction();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [authors, setAuthors] = useState<ContributorInput[]>([{ ...empty(), is_corresponding: true }]);
  const [done, setDone] = useState<string | null>(null);

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Enter an article by hand…
      </Button>
    );
  }

  function update(i: number, patch: Partial<ContributorInput>) {
    setAuthors((list) => list.map((c, j) => (j === i ? { ...c, ...patch } : patch.is_corresponding ? { ...c, is_corresponding: false } : c)));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const get = (k: string) => String(data.get(k) ?? '');
    const body = {
      section_id: Number(get('section_id')),
      article_type: get('article_type'),
      title: get('title'),
      abstract: get('abstract'),
      keywords: get('keywords').split(/[,;]/).map((s) => s.trim()).filter(Boolean),
      contributors: authors.map((c) => ({ ...c, country: c.country || null })),
      ...Object.fromEntries(PUBLISHED_DECLARATIONS.map((k) => [k, get(k)])),
      received_on: get('received_on') || null,
      accepted_on: get('accepted_on'),
      peer_review_note: get('peer_review_note'),
      justification: get('justification'),
    };
    const result = await action.run(() =>
      api<{ id: string; reference: string }>('/admin/articles/manual', { body: action.validate(manualArticleSchema, body) }),
    );
    if (result) {
      setDone(`Entered as ${result.reference}. Place it in an issue to mint its DOI, upload its PDF, then publish.`);
      router.refresh();
    }
  }

  const f = action.fieldErrors;
  return (
    <Card title="Enter an article by hand">
      <form onSubmit={onSubmit} className="space-y-3">
        {action.error && <Alert>{action.error}</Alert>}
        {done && <Alert kind="success">{done}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Section" error={f.section_id}>
            <Select name="section_id" required defaultValue="">
              <option value="" disabled>
                Choose
              </option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Article type" error={f.article_type}>
            <Select name="article_type" defaultValue="research_article">
              {ARTICLE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ARTICLE_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Title" error={f.title}>
          <Input name="title" required />
        </Field>
        <Field label="Abstract" error={f.abstract}>
          <Textarea name="abstract" rows={5} required />
        </Field>
        <Field label="Keywords (comma-separated)" error={f.keywords}>
          <Input name="keywords" required />
        </Field>
        {authors.map((c, i) => (
          <div key={i} className="grid gap-2 rounded border border-stone p-2 sm:grid-cols-3">
            {(['given_name', 'family_name', 'email', 'affiliation', 'orcid', 'country'] as const).map((key) => (
              <Field key={key} label={key.replace('_', ' ')} error={f[`contributors.${i}.${key}`]}>
                <Input value={c[key] ?? ''} onChange={(e) => update(i, { [key]: e.target.value })} />
              </Field>
            ))}
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="corresponding" checked={!!c.is_corresponding} onChange={() => update(i, { is_corresponding: true })} />
              Corresponding
            </label>
          </div>
        ))}
        <Button type="button" variant="secondary" onClick={() => setAuthors((l) => [...l, empty()])}>
          Add an author
        </Button>
        {PUBLISHED_DECLARATIONS.map((k) => (
          <Field key={k} label={DECLARATION_LABELS[k]} error={f[k]}>
            <Textarea name={k} rows={2} required />
          </Field>
        ))}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Received (optional)" error={f.received_on}>
            <Input name="received_on" type="date" />
          </Field>
          <Field label="Accepted" error={f.accepted_on}>
            <Input name="accepted_on" type="date" required />
          </Field>
        </div>
        <Field
          label="Peer review"
          hint="Where and how it was reviewed, and who holds the reports — or that it was not peer reviewed (an editorial)."
          error={f.peer_review_note}
        >
          <Textarea name="peer_review_note" rows={3} required minLength={10} />
        </Field>
        <Field label="Justification (recorded in the audit log)" error={f.justification}>
          <Textarea name="justification" rows={2} required minLength={10} />
        </Field>
        <div className="flex gap-2">
          <Button disabled={action.pending}>Enter article</Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            Close
          </Button>
        </div>
      </form>
    </Card>
  );
}
