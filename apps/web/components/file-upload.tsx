'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AUTHOR_FILE_RULES, type FileKind, type SubmissionFileView } from '@agriome/shared';
import { api, ApiError } from '@/lib/client-api';
import { Alert, Badge, Button, Field, Select, Table, formatDate, label } from './ui';

export function FileList({
  submissionId,
  files,
  removable,
}: {
  submissionId: string;
  files: SubmissionFileView[];
  removable?: (f: SubmissionFileView) => boolean;
}) {
  const router = useRouter();
  async function download(fileId: string) {
    const { url } = await api<{ url: string }>(`/submissions/${submissionId}/files/${fileId}/url`);
    window.location.href = url;
  }
  if (files.length === 0) return <p className="text-sm text-muted">No files yet.</p>;
  return (
    <Table head={['Kind', 'File', 'Round', 'Uploaded', 'Metadata', '']}>
      {files.map((f) => (
        <tr key={f.id} className="border-b border-stone">
          <td className="px-2 py-1">{label(f.kind)}</td>
          <td className="px-2 py-1">
            <button type="button" className="underline" onClick={() => download(f.id)}>
              {f.original_name}
            </button>
          </td>
          <td className="px-2 py-1">{f.round_number ?? '—'}</td>
          <td className="px-2 py-1">{formatDate(f.uploaded_at)}</td>
          <td className="px-2 py-1">{f.scrubbed ? <Badge>properties removed</Badge> : <Badge>not scrubbed</Badge>}</td>
          <td className="px-2 py-1">
            {removable?.(f) && (
              <Button
                variant="secondary"
                onClick={async () => {
                  await api(`/submissions/${submissionId}/files/${f.id}`, { method: 'DELETE' });
                  router.refresh();
                }}
              >
                Remove
              </Button>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}

export function FileUpload({ submissionId, kinds }: { submissionId: string; kinds: FileKind[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setError(null);
    setWarning(null);
    try {
      const uploaded = await api<SubmissionFileView>(`/submissions/${submissionId}/files`, {
        form: new FormData(form),
      });
      if (uploaded.original_name.endsWith('.docx') && !uploaded.scrubbed) {
        setWarning(
          'This file still contains comments or tracked changes, which carry names. Accept all changes and delete comments, then upload it again — or the editors will have to review it by hand.',
        );
      }
      form.reset();
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Upload failed');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      {error && <Alert>{error}</Alert>}
      {warning && <Alert kind="info">{warning}</Alert>}
      <Field label="File type">
        <Select name="kind">
          {kinds.map((k) => (
            <option key={k} value={k}>
              {AUTHOR_FILE_RULES[k]?.label ?? label(k)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="File">
        <input name="file" type="file" required className="text-sm" />
      </Field>
      <Button disabled={pending}>{pending ? 'Uploading…' : 'Upload'}</Button>
    </form>
  );
}
