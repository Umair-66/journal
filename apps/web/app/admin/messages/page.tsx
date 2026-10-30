import Link from 'next/link';
import { AdminAction } from '@/components/admin-action';
import { Badge, Card, formatDate } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Message {
  id: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  handled: boolean;
  handled_at: string | null;
  handled_by: string | null;
  created_at: string;
}

const VIEWS = [
  ['open', 'Open'],
  ['handled', 'Handled'],
  ['all', 'All'],
] as const;

export default async function AdminMessagesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const status = (await searchParams).status ?? 'open';
  const messages = await load<Message[]>(`/admin/messages?status=${encodeURIComponent(status)}`);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Contact messages</h1>
      <nav className="flex gap-4 font-sans text-sm">
        {VIEWS.map(([key, name]) => (
          <Link key={key} href={`?status=${key}`} className={key === status ? 'font-semibold' : ''}>
            {name}
          </Link>
        ))}
      </nav>
      {messages.map((m) => (
        <Card key={m.id} title={m.topic}>
          <p className="font-sans text-xs">
            {m.name} &lt;{m.email}&gt; · {formatDate(m.created_at)}{' '}
            {m.handled ? <Badge>handled by {m.handled_by} {formatDate(m.handled_at)}</Badge> : <Badge>open</Badge>}
          </p>
          <pre className="whitespace-pre-wrap font-sans text-sm">{m.message}</pre>
          <AdminAction
            label={m.handled ? 'Reopen' : 'Mark handled'}
            path={`/admin/messages/${m.id}/handled`}
            extra={{ handled: !m.handled }}
          />
        </Card>
      ))}
      {messages.length === 0 && <p className="text-muted">No messages.</p>}
    </section>
  );
}
