'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  RECOMMENDATIONS,
  REVIEW_SCORES,
  respondToInvitationSchema,
  reviewReportSchema,
  type FileKind,
} from '@agriome/shared';
import { Alert, Button, Card, Field, Select, Textarea, label } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';

export function Respond({ id }: { id: string }) {
  const action = useAction();
  const router = useRouter();
  const [declining, setDeclining] = useState(false);

  async function send(accept: boolean, decline_reason?: string) {
    const ok = await action.run(() =>
      api(`/reviewer/assignments/${id}/respond`, {
        body: action.validate(respondToInvitationSchema, { accept, decline_reason }),
      }),
    );
    if (ok !== undefined) router.refresh();
  }

  return (
    <Card title="Will you review this manuscript?">
      {action.error && <Alert>{action.error}</Alert>}
      {!declining ? (
        <div className="flex gap-3">
          <Button onClick={() => send(true)} disabled={action.pending}>
            Accept — I will review within 21 days
          </Button>
          <Button variant="secondary" onClick={() => setDeclining(true)}>
            Decline
          </Button>
        </div>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(false, formValues(e.currentTarget).decline_reason);
          }}
        >
          <Field label="Reason" error={action.fieldErrors.decline_reason} hint="Including any conflict of interest.">
            <Textarea name="decline_reason" rows={3} />
          </Field>
          <Button variant="danger" disabled={action.pending}>
            Decline invitation
          </Button>
        </form>
      )}
    </Card>
  );
}

export function ReviewerFiles({
  id,
  files,
}: {
  id: string;
  files: { id: string; kind: FileKind; name: string; size_bytes: number }[];
}) {
  const [error, setError] = useState<string | null>(null);
  if (files.length === 0) return <p className="text-sm text-muted">No files are available yet.</p>;
  return (
    <ul className="space-y-1 text-sm">
      {error && <Alert>{error}</Alert>}
      {files.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            className="underline"
            onClick={async () => {
              try {
                const { url } = await api<{ url: string }>(`/reviewer/assignments/${id}/files/${f.id}/url`);
                window.location.href = url;
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {f.name}
          </button>{' '}
          <span className="text-muted">({label(f.kind)})</span>
        </li>
      ))}
    </ul>
  );
}

// The approved review form: five 1–5 scores, recommendation, comments for the
// author, comments for the editor only, and a conflict declaration.
export function ReportForm({ id, form }: { id: string; form: { field: string; label: string; help_text: string }[] }) {
  const action = useAction();
  // Wording from the admin portal; the built-in labels if a field is missing.
  const text = (field: string, fallback: string) => {
    const f = form.find((x) => x.field === field);
    return { label: f?.label ?? fallback, hint: f?.help_text || undefined };
  };
  const router = useRouter();
  const [conflict, setConflict] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    const body = {
      ...Object.fromEntries(Object.keys(REVIEW_SCORES).map((k) => [k, Number(v[k])])),
      recommendation: v.recommendation,
      author_comments: v.author_comments,
      editor_comments: v.editor_comments || undefined,
      conflict_declared: conflict,
      conflict_detail: v.conflict_detail || undefined,
    };
    const ok = await action.run(() =>
      api(`/reviewer/assignments/${id}/report`, { body: action.validate(reviewReportSchema, body) }),
    );
    if (ok !== undefined) router.refresh();
  }

  const f = action.fieldErrors;
  return (
    <Card title="Your report">
      <form onSubmit={onSubmit} className="space-y-4">
        {action.error && <Alert>{action.error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(REVIEW_SCORES).map(([key, name]) => (
            <Field key={key} label={`${text(key, name).label} (1 = poor, 5 = excellent)`} hint={text(key, name).hint} error={f[key]}>
              <Select name={key} defaultValue="" required>
                <option value="" disabled>
                  —
                </option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
          ))}
        </div>
        <Field label={text('recommendation', 'Recommendation').label} error={f.recommendation}>
          <Select name="recommendation" defaultValue="" required>
            <option value="" disabled>
              —
            </option>
            {RECOMMENDATIONS.map((r) => (
              <option key={r} value={r}>
                {label(r)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={text('author_comments', 'Comments for the author').label} error={f.author_comments} hint={text('author_comments', '').hint}>
          <Textarea name="author_comments" rows={10} required />
        </Field>
        <Field label={text('editor_comments', 'Confidential comments for the editor').label} error={f.editor_comments} hint={text('editor_comments', '').hint}>
          <Textarea name="editor_comments" rows={5} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={conflict} onChange={(e) => setConflict(e.target.checked)} /> I have a conflict
          of interest to declare
        </label>
        {conflict && (
          <Field label="Conflict details" error={f.conflict_detail}>
            <Textarea name="conflict_detail" rows={3} />
          </Field>
        )}
        <Button disabled={action.pending}>Submit report</Button>
      </form>
    </Card>
  );
}
