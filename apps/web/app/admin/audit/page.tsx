import { Table, formatDate } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Event {
  id: string;
  occurred_at: string;
  actor: string;
  actor_role: string | null;
  action: string;
  subject_type: string;
  subject_id: string;
  payload: Record<string, unknown>;
  ip_address: string | null;
}

const FILTERS = [
  ['q', 'Search text'],
  ['action', 'Action starts with'],
  ['subject_type', 'Subject type'],
  ['subject_id', 'Subject id'],
  ['from', 'From (YYYY-MM-DD)'],
  ['to', 'To (YYYY-MM-DD)'],
] as const;

// Read-only. There is nothing to edit here and nothing can be: the database
// refuses changes to audit_events.
export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
  const events = await load<Event[]>(`/admin/audit?${qs}`);
  const page = Number(sp.page ?? 1);
  const pageLink = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(qs), page: String(p) })}`;
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <form method="get" className="flex flex-wrap items-end gap-3 font-sans text-sm">
        {FILTERS.map(([name, text]) => (
          <label key={name} className="flex flex-col">
            {text}
            <input name={name} defaultValue={sp[name]} className="rounded border border-stone px-2 py-1" />
          </label>
        ))}
        <button className="rounded bg-field px-3 py-1 text-sheet">Filter</button>
        <a href={`/api/admin/audit/export.csv?${qs}`}>Export CSV</a>
      </form>
      <Table head={['When', 'Action', 'By', 'Subject', 'Detail', 'IP']}>
        {events.map((e) => (
          <tr key={e.id} className="border-b border-stone align-top">
            <td className="whitespace-nowrap px-2 py-1">{formatDate(e.occurred_at)}</td>
            <td className="px-2 py-1">{e.action}</td>
            <td className="px-2 py-1">
              {e.actor}
              {e.actor_role && <div className="text-xs text-muted">{e.actor_role}</div>}
            </td>
            <td className="px-2 py-1 text-xs">
              {e.subject_type}
              <div className="font-mono">{e.subject_id}</div>
            </td>
            <td className="max-w-md break-words px-2 py-1 font-mono text-xs">{JSON.stringify(e.payload)}</td>
            <td className="px-2 py-1 text-xs">{e.ip_address}</td>
          </tr>
        ))}
      </Table>
      <p className="flex gap-4 font-sans text-sm">
        {page > 1 && <a href={pageLink(page - 1)}>← Newer</a>}
        {events.length === 100 && <a href={pageLink(page + 1)}>Older →</a>}
      </p>
    </section>
  );
}
