'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '@/lib/client-api';
import { Alert, Button, Field, Textarea } from './ui';

// An admin upload: one file plus the justification every admin action
// carries (D-120), sent as a multipart form.
export function AdminUpload({ label, path, accept, hint }: { label: string; path: string; accept: string; hint?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!open) {
    return (
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        {label}…
      </Button>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api(path, { form: new FormData(event.currentTarget) });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Upload failed');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded border border-stone bg-sheet p-3">
      <p className="font-sans text-sm font-semibold">{label}</p>
      {error && <Alert>{error}</Alert>}
      <Field label="File" hint={hint}>
        <input name="file" type="file" accept={accept} required className="text-sm" />
      </Field>
      <Field label="Justification (recorded in the audit log)">
        <Textarea name="justification" rows={2} required minLength={10} />
      </Field>
      <div className="flex gap-2">
        <Button disabled={pending}>{pending ? 'Uploading…' : 'Upload'}</Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
    </form>
  );
}
