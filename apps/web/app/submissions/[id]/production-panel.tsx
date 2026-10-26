'use client';

import { useRouter } from 'next/navigation';
import { productionResponseSchema } from '@agriome/shared';
import { Alert, Button, Card, Field, Textarea, formatDate, label } from '@/components/ui';
import { api } from '@/lib/client-api';
import type { AuthorSubmission } from '@/lib/types';
import { formValues, useAction } from '@/lib/use-action';

// The author's side of production: download the copyedit or proof, approve
// it, or say what must change.
export function ProductionPanel({ submission: s }: { submission: AuthorSubmission }) {
  const action = useAction();
  const router = useRouter();
  const rounds = s.production;
  const current = [...rounds].reverse().find((r) => r.stage === s.stage);

  async function download(fileId: string) {
    const { url } = await api<{ url: string }>(`/submissions/${s.id}/files/${fileId}/url`);
    window.location.href = url;
  }

  async function respond(approve: boolean, form?: HTMLFormElement) {
    const comment = form ? formValues(form).comment : undefined;
    const ok = await action.run(() =>
      api(`/submissions/${s.id}/production/${current!.id}/respond`, {
        body: action.validate(productionResponseSchema, { approve, comment: comment || undefined }),
      }),
    );
    if (ok !== undefined) router.refresh();
  }

  return (
    <Card title="Production">
      {action.error && <Alert>{action.error}</Alert>}
      {current && current.author_response === null && (
        <div className="space-y-2">
          <p className="text-sm">
            {current.stage === 'copyediting' ? 'Your copyedited manuscript' : 'Your proof'} (version {current.version}) is ready.{' '}
            <button type="button" className="underline" onClick={() => download(current.file_id)}>
              Download {current.file_name}
            </button>
          </p>
          {current.note && <p className="text-sm">Note: {current.note}</p>}
          <Button onClick={() => respond(true)} disabled={action.pending}>
            Approve
          </Button>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void respond(false, e.currentTarget);
            }}
          >
            <Field label="Or say what must change" error={action.fieldErrors.comment}>
              <Textarea name="comment" rows={3} />
            </Field>
            <Button variant="secondary" disabled={action.pending}>
              Request changes
            </Button>
          </form>
        </div>
      )}
      <ul className="space-y-1 text-sm">
        {rounds.map((r) => (
          <li key={r.id}>
            {label(r.stage)} v{r.version}, {formatDate(r.uploaded_at)} —{' '}
            {r.author_response ? label(r.author_response) : 'awaiting your response'}
            {r.stage === 'proofreading' && r.editor_signed_off ? ' · signed off by the editors' : ''}
          </li>
        ))}
      </ul>
      {s.article?.doi && <p className="text-sm">DOI: {s.article.doi}</p>}
    </Card>
  );
}
