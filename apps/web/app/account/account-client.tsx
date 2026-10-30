'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { profileUpdateSchema, type MeResponse } from '@agriome/shared';
import { Alert, Button, Field, Input, Table, Textarea, formatDate } from '@/components/ui';
import { api } from '@/lib/client-api';
import { useAction } from '@/lib/use-action';

export interface SessionRow {
  id: string;
  created_at: string;
  last_seen_at: string;
  ip_address: string | null;
  user_agent: string | null;
  current: boolean;
}

export function ResendVerification() {
  const [sent, setSent] = useState(false);
  if (sent) return <span>Sent.</span>;
  return (
    <button
      type="button"
      className="underline"
      onClick={() => api('/auth/verify-email/resend', { method: 'POST' }).then(() => setSent(true))}
    >
      Send the link again
    </button>
  );
}

// Title, expertise, reviewing interests and the two opt-ins. Saying you are
// willing to review puts you in front of editors looking for reviewers.
export function ProfileForm({ me }: { me: MeResponse }) {
  const action = useAction();
  const router = useRouter();
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim() || null;
    const body = {
      title: text('title'),
      expertise: text('expertise'),
      reviewing_interests: String(data.get('reviewing_interests') ?? '')
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
      wants_review: data.get('wants_review') === 'on',
      wants_alerts: data.get('wants_alerts') === 'on',
    };
    setSaved(false);
    const ok = await action.run(() => api('/auth/me/profile', { method: 'PATCH', body: action.validate(profileUpdateSchema, body) }));
    if (ok !== undefined) {
      setSaved(true);
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 max-w-xl space-y-3 border-t border-stone pt-4">
      {action.error && <Alert>{action.error}</Alert>}
      {saved && <Alert kind="success">Saved.</Alert>}
      <Field label="Title" hint="Dr, Prof…" error={action.fieldErrors.title}>
        <Input name="title" defaultValue={me.title ?? ''} maxLength={50} />
      </Field>
      <Field label="Areas of expertise" error={action.fieldErrors.expertise}>
        <Textarea name="expertise" rows={3} defaultValue={me.expertise ?? ''} maxLength={2000} />
      </Field>
      <Field label="Reviewing interests" hint="Separate with commas." error={action.fieldErrors.reviewing_interests}>
        <Input name="reviewing_interests" defaultValue={me.reviewing_interests.join(', ')} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="wants_review" defaultChecked={me.wants_review} /> I am willing to review for the journal
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="wants_alerts" defaultChecked={me.wants_alerts} /> Email me when a new issue is published
      </label>
      <Button disabled={action.pending}>Save profile</Button>
    </form>
  );
}

export function SessionList({ sessions }: { sessions: SessionRow[] }) {
  const router = useRouter();
  return (
    <Table head={['Started', 'Last active', 'Address', 'Browser', '']}>
      {sessions.map((s) => (
        <tr key={s.id} className="border-b border-stone">
          <td className="px-2 py-1">{formatDate(s.created_at)}</td>
          <td className="px-2 py-1">{formatDate(s.last_seen_at)}</td>
          <td className="px-2 py-1">{s.ip_address ?? '—'}</td>
          <td className="max-w-xs truncate px-2 py-1">{s.user_agent ?? '—'}</td>
          <td className="px-2 py-1">
            {s.current ? (
              'This session'
            ) : (
              <Button
                variant="secondary"
                onClick={async () => {
                  await api(`/auth/sessions/${s.id}`, { method: 'DELETE' });
                  router.refresh();
                }}
              >
                Sign out
              </Button>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}
