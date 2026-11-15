'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  decisionSchema,
  deskRejectSchema,
  POST_REVIEW_DECISIONS,
  REVIEW_SCORES,
  SIMILARITY_THRESHOLDS,
  similaritySchema,
} from '@jbi/shared';
import { Alert, Badge, Button, Card, Field, Input, Select, Table, Textarea, formatDate, label } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';
import { AttachmentCell } from './team-panels';
import type { EditorSubmission, ReviewerCandidate } from './types';

function useRefresh() {
  const router = useRouter();
  return () => router.refresh();
}

// --------------------------------------------------------------- screening

export function Similarity({ submission: s }: { submission: EditorSubmission }) {
  const action = useAction();
  const refresh = useRefresh();
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    const ok = await action.run(() =>
      api(`/editorial/submissions/${s.id}/similarity`, {
        method: 'PUT',
        body: action.validate(similaritySchema, { total: Number(v.total), max_source: Number(v.max_source) }),
      }),
    );
    if (ok !== undefined) refresh();
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      {action.error && <Alert>{action.error}</Alert>}
      <Field label="Similarity: total %" error={action.fieldErrors.total}>
        <Input name="total" type="number" step="0.01" min="0" max="100" defaultValue={s.similarity.total ?? ''} required />
      </Field>
      <Field label="Largest single source %" error={action.fieldErrors.max_source}>
        <Input name="max_source" type="number" step="0.01" min="0" max="100" defaultValue={s.similarity.max_source ?? ''} required />
      </Field>
      <Button disabled={action.pending}>Record</Button>
      <span className="text-xs text-muted">
        Threshold: total below {SIMILARITY_THRESHOLDS.total}%, no single source above {SIMILARITY_THRESHOLDS.maxSource}%.
        {s.similarity.checked_at && ` Last recorded ${formatDate(s.similarity.checked_at)}.`}
      </span>
    </form>
  );
}

export function SendToReview({ submission: s }: { submission: EditorSubmission }) {
  const action = useAction();
  const refresh = useRefresh();
  return (
    <div className="space-y-2">
      {action.error && <Alert>{action.error}</Alert>}
      <Button
        disabled={action.pending}
        onClick={async () => {
          const ok = await action.run(() => api(`/editorial/submissions/${s.id}/send-to-review`, { method: 'POST' }));
          if (ok !== undefined) refresh();
        }}
      >
        Send to review
      </Button>
    </div>
  );
}

export function DeskReject({ submission: s }: { submission: EditorSubmission }) {
  const action = useAction();
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button variant="danger" onClick={() => setOpen(true)}>
        Desk reject…
      </Button>
    );
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ok = await action.run(() =>
      api(`/editorial/submissions/${s.id}/desk-reject`, {
        body: action.validate(deskRejectSchema, formValues(e.currentTarget)),
      }),
    );
    if (ok !== undefined) refresh();
  }
  return (
    <form onSubmit={onSubmit} className="space-y-2">
      {action.error && <Alert>{action.error}</Alert>}
      <Field label="Letter to the author" error={action.fieldErrors.letter_to_author} hint="Replace the bracketed reason.">
        <Textarea name="letter_to_author" rows={12} defaultValue={s.templates.desk_reject} />
      </Field>
      <Button variant="danger" disabled={action.pending}>
        Desk reject and send letter
      </Button>
    </form>
  );
}

// ------------------------------------------------------------------- files

export function EditorFiles({ submission: s }: { submission: EditorSubmission }) {
  const refresh = useRefresh();
  const [error, setError] = useState<string | null>(null);
  async function download(fileId: string) {
    const { url } = await api<{ url: string }>(`/editorial/submissions/${s.id}/files/${fileId}/url`);
    window.location.href = url;
  }
  async function clear(fileId: string) {
    const note = window.prompt('What did you check? (recorded in the audit log)');
    if (!note) return;
    try {
      await api(`/editorial/submissions/${s.id}/files/${fileId}/clear`, { body: { note } });
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      {error && <Alert>{error}</Alert>}
      <Table head={['Kind', 'File', 'Round', 'Released to reviewers', '']}>
        {s.files.map((f) => (
          <tr key={f.id} className="border-b border-stone align-top">
            <td className="px-2 py-1">{label(f.kind)}</td>
            <td className="px-2 py-1">
              <button type="button" className="underline" onClick={() => download(f.id)}>
                {f.original_name}
              </button>
            </td>
            <td className="px-2 py-1">{f.round_number ?? 'pending'}</td>
            <td className="px-2 py-1">
              {f.kind === 'title_page' ? (
                'Never'
              ) : f.scrubbed ? (
                <Badge>yes{f.scrub_report?.cleared_note ? ' (cleared by editor)' : ''}</Badge>
              ) : (
                <span>
                  <Badge>no</Badge>{' '}
                  {f.scrub_report?.residual_risks?.join('; ') ?? 'not a .docx — check by hand'}
                </span>
              )}
            </td>
            <td className="px-2 py-1">
              {!f.scrubbed && f.kind !== 'title_page' && (
                <Button variant="secondary" onClick={() => clear(f.id)}>
                  Clear for reviewers
                </Button>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}

// --------------------------------------------------------------- reviewers

export function Assignments({ submission: s }: { submission: EditorSubmission }) {
  const refresh = useRefresh();
  const [error, setError] = useState<string | null>(null);
  async function close(id: string, what: 'cancel' | 'unresponsive') {
    const reason = window.prompt(what === 'cancel' ? 'Reason for cancelling (optional)' : 'Note (optional)') ?? undefined;
    try {
      await api(`/editorial/assignments/${id}/${what}`, { body: { reason: reason || undefined } });
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (s.assignments.length === 0) return <p className="text-sm text-muted">No reviewers invited yet.</p>;
  return (
    <>
      {error && <Alert>{error}</Alert>}
      <Table head={['Round', 'Reviewer', 'Status', 'Invited', 'Respond by', 'Review due', 'Reminders', 'Attachment', '']}>
        {s.assignments.map((a) => (
          <tr key={a.id} className="border-b border-stone align-top">
            <td className="px-2 py-1">{a.round_number}</td>
            <td className="px-2 py-1">
              {a.given_name} {a.family_name}
              <div className="text-xs text-muted">{a.affiliation}</div>
            </td>
            <td className="px-2 py-1">
              <Badge>{label(a.status)}</Badge>
              {a.escalated_at && <div className="text-xs text-danger">escalated</div>}
              {a.decline_reason && <div className="text-xs">“{a.decline_reason}”</div>}
              {a.closed_reason && <div className="text-xs">{a.closed_reason}</div>}
            </td>
            <td className="px-2 py-1">{formatDate(a.invited_at)}</td>
            <td className="px-2 py-1">{formatDate(a.response_due)}</td>
            <td className="px-2 py-1">{a.status === 'invited' ? '—' : formatDate(a.review_due)}</td>
            <td className="px-2 py-1">{a.reminders_sent}</td>
            <td className="px-2 py-1">
              <AttachmentCell submissionId={s.id} a={a} />
            </td>
            <td className="space-y-1 px-2 py-1">
              {['invited', 'accepted', 'in_progress', 'overdue'].includes(a.status) && (
                <>
                  <Button variant="secondary" onClick={() => close(a.id, 'unresponsive')}>
                    Unresponsive
                  </Button>{' '}
                  <Button variant="secondary" onClick={() => close(a.id, 'cancel')}>
                    Cancel
                  </Button>
                </>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}

export function ReviewerSearch({ submission: s }: { submission: EditorSubmission }) {
  const action = useAction();
  const refresh = useRefresh();
  const [results, setResults] = useState<ReviewerCandidate[] | null>(null);

  async function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const params = new URLSearchParams(
      Object.entries(formValues(e.currentTarget)).filter(([, v]) => v) as [string, string][],
    );
    const found = await action.run(() => api<ReviewerCandidate[]>(`/editorial/submissions/${s.id}/reviewers?${params}`));
    if (found) setResults(found);
  }

  async function invite(id: string) {
    const ok = await action.run(() => api(`/editorial/submissions/${s.id}/assignments`, { body: { reviewer_id: id } }));
    if (ok !== undefined) {
      setResults((r) => r?.map((c) => (c.id === id ? { ...c, in_this_round: true } : c)) ?? null);
      refresh();
    }
  }

  return (
    <div className="space-y-3">
      <h3 className="font-medium">Find a reviewer</h3>
      <form onSubmit={search} className="flex flex-wrap items-end gap-3">
        <Field label="Interest or name">
          <Input name="q" defaultValue={s.keywords[0] ?? ''} />
        </Field>
        <Field label="Affiliation">
          <Input name="affiliation" />
        </Field>
        <Field label="Country">
          <Input name="country" maxLength={2} className="w-16" />
        </Field>
        <Button disabled={action.pending}>Search</Button>
      </form>
      {action.error && <Alert>{action.error}</Alert>}
      {results && (
        <Table head={['Reviewer', 'Interests', 'Open reviews', 'Done (12 mo)', 'Declined (12 mo)', '']}>
          {results.map((c) => (
            <tr key={c.id} className="border-b border-stone align-top">
              <td className="px-2 py-1">
                {c.given_name} {c.family_name}
                {/* The email tells apart reviewers with the same name. */}
                <div className="text-xs text-muted" data-testid="candidate-email">{c.email}</div>
                <div className="text-xs text-muted">
                  {c.affiliation} {c.country && `(${c.country})`}
                </div>
                {c.conflicts.map((r) => (
                  <div key={r} className="text-xs text-danger">
                    Conflict: {r}
                  </div>
                ))}
              </td>
              <td className="px-2 py-1 text-xs">
                {c.reviewing_interests?.join(', ') ?? '—'}
                {c.expertise && <div className="text-muted">{c.expertise}</div>}
                {!c.has_reviewer_role && <div className="text-muted">Willing to review (no reviewer role yet)</div>}
              </td>
              <td className="px-2 py-1">{c.active_load}</td>
              <td className="px-2 py-1">{c.completed_last_year}</td>
              <td className="px-2 py-1">{c.declined_last_year}</td>
              <td className="px-2 py-1">
                {c.in_this_round ? (
                  'Invited'
                ) : (
                  <Button disabled={c.conflicts.length > 0 || action.pending} onClick={() => invite(c.id)}>
                    Invite
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

// --------------------------------------------------------------- decision

// Reports from the current round side by side, a recommendation summary, and
// the decision form with its letter.
export function DecisionPanel({ submission: s }: { submission: EditorSubmission }) {
  const action = useAction();
  const refresh = useRefresh();
  const reports = s.assignments.filter((a) => a.round_number === s.current_round && a.status === 'submitted');
  const [decision, setDecision] = useState<string>('minor_revision');
  const [letter, setLetter] = useState<string>(s.templates.decisions.minor_revision ?? '');

  const tally = reports.reduce<Record<string, number>>((acc, r) => {
    if (r.recommendation) acc[r.recommendation] = (acc[r.recommendation] ?? 0) + 1;
    return acc;
  }, {});

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    const ok = await action.run(() =>
      api(`/editorial/submissions/${s.id}/decisions`, {
        body: action.validate(decisionSchema, {
          decision,
          letter_to_author: v.letter_to_author,
          internal_note: v.internal_note || undefined,
        }),
      }),
    );
    if (ok !== undefined) refresh();
  }

  return (
    <Card title={`Reports and decision — round ${s.current_round}`}>
      {reports.length === 0 ? (
        <p className="text-sm text-muted">No reports submitted in this round yet. Two are needed before a decision.</p>
      ) : (
        <>
          <p className="text-sm">
            Recommendations:{' '}
            {Object.entries(tally)
              .map(([k, n]) => `${label(k)} × ${n}`)
              .join(' · ')}
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {reports.map((r, i) => (
              <div key={r.id} className="space-y-2 rounded border border-stone p-3 text-sm">
                <p className="font-medium">
                  Reviewer {i + 1}: {r.given_name} {r.family_name}
                </p>
                <p>
                  Recommendation: <strong>{label(r.recommendation ?? '')}</strong>
                </p>
                <dl className="grid grid-cols-[1fr_auto] gap-x-2">
                  {Object.entries(REVIEW_SCORES).map(([key, name]) => (
                    <div key={key} className="contents">
                      <dt>{name}</dt>
                      <dd>{r[key as keyof typeof REVIEW_SCORES] ?? '—'} / 5</dd>
                    </div>
                  ))}
                </dl>
                {r.conflict_declared && <Alert kind="info">Declared a conflict: {r.conflict_detail}</Alert>}
                <div>
                  <p className="font-medium">For the author</p>
                  <pre className="whitespace-pre-wrap font-sans">{r.author_comments}</pre>
                </div>
                <div>
                  <p className="font-medium">For the editor only</p>
                  <pre className="whitespace-pre-wrap font-sans">{r.editor_comments || '—'}</pre>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <form onSubmit={onSubmit} className="space-y-3">
        {action.error && <Alert>{action.error}</Alert>}
        <Field label="Decision">
          <Select
            value={decision}
            onChange={(e) => {
              setDecision(e.target.value);
              setLetter(s.templates.decisions[e.target.value] ?? letter);
            }}
          >
            {POST_REVIEW_DECISIONS.map((d) => (
              <option key={d} value={d}>
                {label(d)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Letter to the author"
          error={action.fieldErrors.letter_to_author}
          hint="Reviewer comments for the author are included, numbered and without names."
        >
          <Textarea name="letter_to_author" rows={14} value={letter} onChange={(e) => setLetter(e.target.value)} />
        </Field>
        <Field label="Internal note (editors only)">
          <Textarea name="internal_note" rows={3} />
        </Field>
        <Button disabled={action.pending}>Record decision and send letter</Button>
      </form>
    </Card>
  );
}
