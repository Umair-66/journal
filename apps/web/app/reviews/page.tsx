import Link from 'next/link';
import type { ReviewStatus } from '@agriome/shared';
import { Badge, Page, Table, formatDate, label } from '@/components/ui';
import { load, requireUser } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Row {
  id: string;
  title: string;
  status: ReviewStatus;
  round_number: number;
  response_due: string;
  review_due: string;
  completed_at: string | null;
}

export default async function MyReviewsPage() {
  await requireUser();
  const rows = await load<Row[]>('/reviewer/assignments');
  return (
    <Page title="My reviews">
      {rows.length === 0 ? (
        <p className="text-muted">No invitations yet.</p>
      ) : (
        <Table head={['Manuscript', 'Round', 'Status', 'Due']}>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-stone">
              <td className="px-2 py-1">
                <Link href={`/reviews/${r.id}`}>{r.title}</Link>
              </td>
              <td className="px-2 py-1">{r.round_number}</td>
              <td className="px-2 py-1">
                <Badge>{label(r.status)}</Badge>
              </td>
              <td className="px-2 py-1">
                {r.status === 'invited' ? `Respond by ${formatDate(r.response_due)}` : formatDate(r.review_due)}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Page>
  );
}
