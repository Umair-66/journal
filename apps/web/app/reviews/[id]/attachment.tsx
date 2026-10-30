'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Card, Field } from '@/components/ui';
import { api, ApiError } from '@/lib/client-api';

// One file with the report — an annotated manuscript or marked-up PDF. It
// goes to the editors; the authors see it only if an editor forwards it.
export function ReviewAttachment({
  id,
  attachment,
  editable,
}: {
  id: string;
  attachment: { name: string; size_bytes: number } | null;
  editable: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card title="Attachment">
      <p className="text-sm text-muted">
        Optional. Remove your name from comments and tracked changes first: the editors may forward the file to the
        authors.
      </p>
      {error && <Alert>{error}</Alert>}
      {attachment ? (
        <div className="flex items-center gap-3 text-sm">
          <span>
            {attachment.name} ({Math.ceil(attachment.size_bytes / 1024)} KB)
          </span>
          {editable && (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => run(() => api(`/reviewer/assignments/${id}/attachment`, { method: 'DELETE' }))}
            >
              Remove
            </Button>
          )}
        </div>
      ) : editable ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void run(() => api(`/reviewer/assignments/${id}/attachment`, { form }));
          }}
        >
          <Field label="File (.pdf or .docx)">
            <input name="file" type="file" accept=".pdf,.docx" required className="text-sm" />
          </Field>
          <Button disabled={pending}>{pending ? 'Uploading…' : 'Attach'}</Button>
        </form>
      ) : (
        <p className="text-sm">None.</p>
      )}
    </Card>
  );
}
