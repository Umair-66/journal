import type { Metadata } from 'next';
import { formatDate, Table } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Platform audit' };

interface Event {
  id: string;
  occurred_at: string;
  journal: string | null;
  action: string;
  actor: string;
  payload: Record<string, unknown>;
}

// Every platform action, each against the journal it concerns. Read-only.
export default async function PlatformAuditPage() {
  const events = await load<Event[]>('/platform/audit');
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Platform audit</h1>
      <Table head={['When', 'Journal', 'Action', 'By', 'Detail']}>
        {events.map((e) => (
          <tr key={e.id} className="border-b border-stone align-top">
            <td className="py-1 pr-4">{formatDate(e.occurred_at)}</td>
            <td className="py-1 pr-4">{e.journal ?? '—'}</td>
            <td className="py-1 pr-4">{e.action}</td>
            <td className="py-1 pr-4">{e.actor}</td>
            <td className="max-w-md truncate py-1 font-mono text-xs">{JSON.stringify(e.payload)}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
