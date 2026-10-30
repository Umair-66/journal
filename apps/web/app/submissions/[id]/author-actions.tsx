'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { withdrawSchema } from '@agriome/shared';
import { Alert, Button, Card, Field, Textarea } from '@/components/ui';
import { api } from '@/lib/client-api';
import { useAction } from '@/lib/use-action';

// Withdrawing before a decision. The editors are told the reason; any
// reviewer still working is stood down.
export function WithdrawPanel({ submissionId }: { submissionId: string }) {
  const action = useAction();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '');
    const ok = await action.run(() =>
      api(`/submissions/${submissionId}/withdraw`, { body: action.validate(withdrawSchema, { reason }) }),
    );
    if (ok !== undefined) router.refresh();
  }

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Withdraw this submission…
      </Button>
    );
  }
  return (
    <Card title="Withdraw this submission">
      <form onSubmit={onSubmit} className="space-y-3">
        {action.error && <Alert>{action.error}</Alert>}
        <Field label="Why are you withdrawing it?" error={action.fieldErrors.reason}>
          <Textarea name="reason" rows={3} required minLength={10} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" required /> I understand this cannot be undone.
        </label>
        <div className="flex gap-2">
          <Button variant="danger" disabled={action.pending}>
            Withdraw
          </Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

// A reviewer's attachment the editor forwarded, under its neutral name.
export function AttachmentLink({ submissionId, attachment }: { submissionId: string; attachment: { id: string; name: string } }) {
  async function download() {
    const { url } = await api<{ url: string }>(`/submissions/${submissionId}/files/${attachment.id}/url`);
    window.location.href = url;
  }
  return (
    <button type="button" className="text-sm underline" onClick={download}>
      Attachment: {attachment.name}
    </button>
  );
}
