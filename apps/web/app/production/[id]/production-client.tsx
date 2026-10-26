'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Card, Field, Textarea } from '@/components/ui';
import { api, ApiError } from '@/lib/client-api';
import type { ProductionView } from './page';

export function ProductionDownload({ submissionId, fileId, name }: { submissionId: string; fileId: string; name: string }) {
  return (
    <button
      type="button"
      className="underline"
      onClick={async () => {
        const { url } = await api<{ url: string }>(`/production/submissions/${submissionId}/files/${fileId}/url`);
        window.location.href = url;
      }}
    >
      {name}
    </button>
  );
}

// The next step for this submission, whatever it is. The api decides whether
// the signed-in role may take it (403 otherwise).
export function ProductionActions({ view: p }: { view: ProductionView }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function act(path: string, init: { form?: FormData } = {}) {
    setPending(true);
    setError(null);
    try {
      await api(path, { method: 'POST', ...init });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong');
    } finally {
      setPending(false);
    }
  }

  const latest = [...p.rounds].reverse().find((r) => r.stage === p.stage);
  const base = `/production/submissions/${p.id}`;
  const needsUpload = (p.stage === 'copyediting' || p.stage === 'proofreading') && (!latest || latest.author_response === 'changes_requested');

  return (
    <Card title="Next step">
      {error && <Alert>{error}</Alert>}
      {p.stage === 'accepted' && (
        <Button disabled={pending} onClick={() => act(`${base}/start`)}>
          Start production (copyediting)
        </Button>
      )}
      {needsUpload && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(`${base}/${p.stage === 'copyediting' ? 'copyedits' : 'proofs'}`, { form: new FormData(e.currentTarget) });
          }}
        >
          <Field label={p.stage === 'copyediting' ? 'Copyedited manuscript (.docx)' : 'Proof (.pdf)'}>
            <input type="file" name="file" required accept={p.stage === 'copyediting' ? '.docx' : '.pdf'} />
          </Field>
          <Field label="Note to the author (optional)">
            <Textarea name="note" rows={2} />
          </Field>
          <Button disabled={pending}>Send to the author</Button>
        </form>
      )}
      {latest && latest.author_response === null && <p className="text-sm">Waiting for the author to respond to version {latest.version}.</p>}
      {p.stage === 'copyediting' && latest?.author_response === 'approved' && (
        <Button disabled={pending} onClick={() => act(`${base}/start-proofreading`)}>
          Start proofreading
        </Button>
      )}
      {p.stage === 'proofreading' && latest?.author_response === 'approved' && !latest.editor_signed_off_at && (
        <Button disabled={pending} onClick={() => act(`${base}/rounds/${latest.id}/sign-off`)}>
          Sign off proof version {latest.version}
        </Button>
      )}
      {p.stage === 'proofreading' && latest?.author_response === 'approved' && latest.editor_signed_off_at && (
        <Button disabled={pending} onClick={() => act(`${base}/galley`)}>
          Publish the galley to the public bucket
        </Button>
      )}
      {p.stage === 'scheduled' && !p.article?.doi && (
        <p className="text-sm">Ready. Place it in an issue (Admin → Issues) to mint its DOI.</p>
      )}
      {p.article && !p.article.published_at && p.article.doi && (
        <Button disabled={pending || !p.publishable?.ok} onClick={() => act(`/production/articles/${p.article!.id}/publish`)}>
          Publish online first
        </Button>
      )}
    </Card>
  );
}
