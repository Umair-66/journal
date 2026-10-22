'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Table, formatDate } from '@/components/ui';
import { api } from '@/lib/client-api';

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
