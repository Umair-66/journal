import Link from 'next/link';
import { AdminAction } from '@/components/admin-action';
import { Badge, Table, formatDate, label } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Row {
  id: string;
  volume: number;
  number: number;
  year: number;
  title: string | null;
  status: string;
  scheduled_for: string;
  published_at: string | null;
  articles: number;
  research_articles: number;
}

export default async function AdminIssuesPage() {
  const issues = await load<Row[]>('/admin/issues');
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Issues</h1>
      <AdminAction
        label="Create an issue"
        path="/admin/issues"
        fields={[
          { name: 'volume', label: 'Volume', type: 'number', required: true },
          { name: 'number', label: 'Number', type: 'number', required: true },
          { name: 'year', label: 'Year', type: 'number', required: true },
          { name: 'title', label: 'Title (themed issues only)', type: 'text' },
          { name: 'scheduled_for', label: 'Scheduled publication date', type: 'date', required: true },
        ]}
      />
      <Table head={['Issue', 'Status', 'Scheduled', 'Articles', 'Research articles', 'Published']}>
        {issues.map((i) => (
          <tr key={i.id} className="border-b border-stone">
            <td className="px-2 py-1">
              <Link href={`/admin/issues/${i.id}`}>
                Vol. {i.volume}, No. {i.number} ({i.year})
              </Link>
              {i.title && <div className="text-xs">{i.title}</div>}
            </td>
            <td className="px-2 py-1">
              <Badge>{label(i.status)}</Badge>
            </td>
            <td className="px-2 py-1">{i.scheduled_for}</td>
            <td className="px-2 py-1">{i.articles}</td>
            <td className="px-2 py-1">{i.research_articles}</td>
            <td className="px-2 py-1">{formatDate(i.published_at)}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
