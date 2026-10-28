'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Card, Field, Textarea } from '@/components/ui';
import { api, ApiError } from '@/lib/client-api';
import type { DepositView, ProductionView } from './page';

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

// Crossref and preservation deposits. Sending, reading the submission log
// and retrying also happen in the background job; these act at once.
export function DepositActions({ articleId, deposits }: { articleId: string; deposits: DepositView[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const crossref = deposits.find((d) => d.target === 'crossref');
  const preservation = deposits.find((d) => d.target === 'preservation');
  const base = `/production/articles/${articleId}/deposits`;

  async function act(path: string) {
    setPending(true);
    setError(null);
    try {
      await api(path, { method: 'POST' });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {error && <Alert>{error}</Alert>}
      {crossref?.status !== 'submitted' && (
        <Button disabled={pending} onClick={() => act(`${base}/crossref`)}>
          {crossref ? 'Deposit with Crossref again' : 'Deposit with Crossref'}
        </Button>
      )}
      {crossref?.status === 'submitted' && (
        <Button disabled={pending} onClick={() => act(`${base}/crossref/check`)}>
          Check the Crossref result
        </Button>
      )}
      {preservation?.status !== 'succeeded' && (
        <Button disabled={pending} onClick={() => act(`${base}/preservation`)}>
          Deposit for preservation
        </Button>
      )}
    </div>
  );
}
