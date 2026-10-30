'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  ABSTRACT_WORD_LIMITS,
  ARTICLE_TYPE_LABELS,
  ARTICLE_TYPES,
  DECLARATION_LABELS,
  declarationsSchema,
  metadataSchema,
  submissionTypeSchema,
  submitSchema,
  type ContributorInput,
} from '@agriome/shared';
import { FileList, FileUpload } from '@/components/file-upload';
import { Alert, Button, Card, Field, Input, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/client-api';
import type { AuthorSubmission, ChecklistItem, Section } from '@/lib/types';
import { formValues, useAction } from '@/lib/use-action';

function useStepNav(id: string) {
  const router = useRouter();
  return (step: number) => router.push(`/submissions/${id}/edit?step=${step}`);
}

// ------------------------------------------------------------------ step 1

export function StepType({ sections, submission }: { sections: Section[]; submission?: AuthorSubmission }) {
  const action = useAction();
  const router = useRouter();
  const [sectionId, setSectionId] = useState<number | null>(submission?.section.id ?? null);
  const subtopics = sections.find((s) => s.id === sectionId)?.subtopics ?? [];

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const body = {
      section_id: Number(values.section_id),
      article_type: values.article_type,
      subtopic: subtopics.length > 0 ? values.subtopic || null : null,
    };
    const result = await action.run(async () => {
      const valid = action.validate(submissionTypeSchema, body);
      if (submission) {
        await api(`/submissions/${submission.id}/type`, { method: 'PATCH', body: valid });
        return submission.id;
      }
      return (await api<{ id: string }>('/submissions', { body: valid })).id;
    });
    if (result) router.push(`/submissions/${result}/edit?step=2`);
  }

  return (
    <form onSubmit={onSubmit} className="max-w-xl space-y-4">
      {action.error && <Alert>{action.error}</Alert>}
      <Field label="Section" error={action.fieldErrors.section_id}>
        <Select
          name="section_id"
          defaultValue={submission?.section.id ?? ''}
          onChange={(e) => setSectionId(Number(e.target.value))}
          required
        >
          <option value="" disabled>
            Choose a section
          </option>
          {sections
            .filter((s) => s.accepts_submissions)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
        </Select>
      </Field>
      {subtopics.length > 0 && (
        <Field label="Sub-topic" error={action.fieldErrors.subtopic}>
          <Select name="subtopic" defaultValue={submission?.subtopic ?? ''} required>
            <option value="" disabled>
              Choose a sub-topic
            </option>
            {subtopics.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <details className="text-sm">
        <summary>Section scopes</summary>
        <dl className="mt-2 space-y-2">
          {sections.map((s) => (
            <div key={s.id}>
              <dt className="font-medium">{s.title}</dt>
              <dd className="text-muted">{s.scope}</dd>
            </div>
          ))}
        </dl>
      </details>
      <Field label="Article type" error={action.fieldErrors.article_type}>
        <Select name="article_type" defaultValue={submission?.article_type ?? 'research_article'}>
          {ARTICLE_TYPES.map((t) => (
            <option key={t} value={t}>
              {ARTICLE_TYPE_LABELS[t]} (abstract ≤ {ABSTRACT_WORD_LIMITS[t]} words)
            </option>
          ))}
        </Select>
      </Field>
      <Button disabled={action.pending}>Save and continue</Button>
    </form>
  );
}

// ------------------------------------------------------------------ step 2

const emptyContributor = (): ContributorInput => ({
  given_name: '',
  family_name: '',
  email: '',
  affiliation: '',
  country: null,
  orcid: '',
  is_corresponding: false,
});

export function StepMetadata({ submission }: { submission: AuthorSubmission }) {
  const action = useAction();
  const next = useStepNav(submission.id);
  const [contributors, setContributors] = useState<ContributorInput[]>(
    submission.contributors.length > 0 ? submission.contributors : [{ ...emptyContributor(), is_corresponding: true }],
  );

  function update(i: number, patch: Partial<ContributorInput>) {
    setContributors((list) => list.map((c, j) => (j === i ? { ...c, ...patch } : patch.is_corresponding ? { ...c, is_corresponding: false } : c)));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const body = {
      title: values.title,
      abstract: values.abstract,
      keywords: (values.keywords ?? '').split(/[;,]/).map((k) => k.trim()).filter(Boolean),
      contributors: contributors.map((c) => ({ ...c, country: c.country || null })),
    };
    const ok = await action.run(() =>
      api(`/submissions/${submission.id}/metadata`, { method: 'PUT', body: action.validate(metadataSchema, body) }),
    );
    if (ok !== undefined) next(3);
  }

  const f = action.fieldErrors;
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {action.error && <Alert>{action.error}</Alert>}
      <Field label="Title" error={f.title}>
        <Input name="title" defaultValue={submission.title} required />
      </Field>
      <Field
        label="Abstract"
        error={f.abstract}
        hint={`At most ${ABSTRACT_WORD_LIMITS[submission.article_type]} words for a ${ARTICLE_TYPE_LABELS[submission.article_type].toLowerCase()}.`}
      >
        <Textarea name="abstract" rows={8} defaultValue={submission.abstract} required />
      </Field>
      <Field label="Keywords (separate with commas)" error={f.keywords} hint="3 to 10 keywords.">
        <Input name="keywords" defaultValue={submission.keywords.join(', ')} required />
      </Field>

      <h2 className="text-lg font-semibold">Authors</h2>
      <p className="text-sm text-muted">Every author needs an ORCID iD. Author details go to the editors only — never to reviewers.</p>
      {f.contributors && <Alert>{f.contributors}</Alert>}
      {contributors.map((c, i) => (
        <Card key={i} title={`Author ${i + 1}`}>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['given_name', 'family_name', 'email', 'affiliation', 'orcid', 'country'] as const).map((key) => (
              <Field key={key} label={key.replace('_', ' ')} error={f[`contributors.${i}.${key}`]}>
                <Input value={c[key] ?? ''} onChange={(e) => update(i, { [key]: e.target.value })} />
              </Field>
            ))}
          </div>
          <div className="flex items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="corresponding" checked={!!c.is_corresponding} onChange={() => update(i, { is_corresponding: true })} />
              Corresponding author
            </label>
            {contributors.length > 1 && (
              <Button type="button" variant="secondary" onClick={() => setContributors((l) => l.filter((_, j) => j !== i))}>
                Remove
              </Button>
            )}
          </div>
        </Card>
      ))}
      <div className="flex gap-3">
        <Button type="button" variant="secondary" onClick={() => setContributors((l) => [...l, emptyContributor()])}>
          Add an author
        </Button>
        <Button disabled={action.pending}>Save and continue</Button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ step 3

export function StepFiles({ submission }: { submission: AuthorSubmission }) {
  const next = useStepNav(submission.id);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Upload the anonymised manuscript as .docx — document properties (author, company) are stripped automatically on
        upload. Put names, affiliations and acknowledgements in the separate title page, which reviewers never see.
      </p>
      <FileUpload submissionId={submission.id} kinds={['manuscript_anonymised', 'title_page', 'figure', 'supplementary', 'cover_letter']} />
      <FileList submissionId={submission.id} files={submission.files} removable={(f) => f.round_number === null} />
      <Button onClick={() => next(4)}>Continue</Button>
    </div>
  );
}

// ------------------------------------------------------------------ step 4

export function StepDeclarations({ submission }: { submission: AuthorSubmission }) {
  const action = useAction();
  const next = useStepNav(submission.id);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const ok = await action.run(() =>
      api(`/submissions/${submission.id}/declarations`, {
        method: 'PUT',
        body: action.validate(declarationsSchema, values),
      }),
    );
    if (ok !== undefined) next(5);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {action.error && <Alert>{action.error}</Alert>}
      {(Object.keys(DECLARATION_LABELS) as (keyof typeof DECLARATION_LABELS)[]).map((key) => (
        <Field key={key} label={DECLARATION_LABELS[key]} error={action.fieldErrors[key]}>
          <Textarea name={key} defaultValue={submission.declarations[key] ?? ''} required />
        </Field>
      ))}
      <Button disabled={action.pending}>Save and continue</Button>
    </form>
  );
}

// ------------------------------------------------------------------ step 5

// The checklist comes from the api: which items apply depends on the
// journal's review model.
export function StepConfirm({
  submission,
  checklist: items,
  open = true,
}: {
  submission: AuthorSubmission;
  checklist: ChecklistItem[];
  // Submissions closed by the journal: the draft is kept, the button hidden.
  open?: boolean;
}) {
  const action = useAction();
  const router = useRouter();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const checklist = Object.fromEntries(items.map((i) => [i.key, data.get(i.key) === 'on']));
    const ok = await action.run(() =>
      api(`/submissions/${submission.id}/submit`, { body: action.validate(submitSchema, { checklist }) }),
    );
    if (ok !== undefined) router.push(`/submissions/${submission.id}?submitted=1`);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {submission.missing.length > 0 && (
        <Alert>Still needed before you can submit: {submission.missing.join(', ')}.</Alert>
      )}
      {action.error && <Alert>{action.error}</Alert>}
      <Card title="Summary">
        <p className="font-medium">{submission.title || 'Untitled'}</p>
        <p className="text-sm">
          {submission.section.title} · {ARTICLE_TYPE_LABELS[submission.article_type]} · {submission.contributors.length} author(s) ·{' '}
          {submission.files.length} file(s)
        </p>
      </Card>
      <fieldset className="space-y-2">
        <legend className="font-medium">Confirm each statement</legend>
        {items.map(({ key, text }) => (
          <label key={key} className="flex gap-2 text-sm">
            <input type="checkbox" name={key} required /> {text}
          </label>
        ))}
      </fieldset>
      {open ? (
        <Button disabled={action.pending || submission.missing.length > 0}>Submit manuscript</Button>
      ) : (
        <Alert kind="info">Online submission is closed at the moment. Your draft is kept; submit it when it reopens.</Alert>
      )}
    </form>
  );
}
