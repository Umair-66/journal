import type { Metadata } from 'next';
import Link from 'next/link';
import type { PlanView, PlatformJournal } from '@jbi/shared';
import { AdminAction } from '@/components/admin-action';
import { Badge, formatDate, label, Table } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Journals' };

type Search = Promise<{ status?: string }>;

export default async function PlatformJournalsPage({ searchParams }: { searchParams: Search }) {
  const { status } = await searchParams;
  const [journals, plans] = await Promise.all([
    load<PlatformJournal[]>(`/platform/journals${status ? `?status=${encodeURIComponent(status)}` : ''}`),
    load<PlanView[]>('/platform/plans'),
  ]);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Journals{status ? ` (${label(status)})` : ''}</h1>
      <AdminAction
        label="Create a journal"
        path="/platform/journals"
        justification={false}
        fields={[
          { name: 'name', label: 'Name', type: 'text', required: true },
          { name: 'slug', label: 'Address', type: 'text', hint: 'Lower-case letters, digits and hyphens; also its subdomain', required: true },
          { name: 'short_code', label: 'Short code', type: 'text', hint: 'Prefix of manuscript references, e.g. JPP', required: true },
          { name: 'plan', label: 'Plan', type: 'select', options: plans.map((p) => ({ value: p.code, label: p.name })) },
          { name: 'owner_email', label: 'Owner’s email', type: 'email', required: true },
          { name: 'owner_given_name', label: 'Owner’s given name', type: 'text', required: true },
          { name: 'owner_family_name', label: 'Owner’s family name', type: 'text', required: true },
        ]}
      />
      <Table head={['Journal', 'Status', 'Plan', 'Domain', 'Owner', 'Created']}>
        {journals.map((j) => (
          <tr key={j.id} className="border-b border-stone" data-testid="journal-row">
            <td className="py-1 pr-4">
              <Link href={`/platform/journals/${j.slug}`}>{j.name}</Link> <span className="text-muted">({j.short_code})</span>
            </td>
            <td className="py-1 pr-4">
              <Badge>{label(j.status)}</Badge>
            </td>
            <td className="py-1 pr-4">{j.plan ?? '—'}</td>
            <td className="py-1 pr-4">{j.primary_domain}</td>
            <td className="py-1 pr-4">{j.owner?.email ?? '—'}</td>
            <td className="py-1">{formatDate(j.created_at)}</td>
          </tr>
        ))}
      </Table>
      {journals.length === 0 && <p className="text-muted">No journals.</p>}
    </section>
  );
}
