import Link from 'next/link';
import { ARTICLE_TYPE_LABELS } from '@agriome/shared';
import { Badge, Page, Table, formatDate, label } from '@/components/ui';
import { load, requireUser } from '@/lib/server-api';
import type { SubmissionSummary } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function MySubmissionsPage() {
  await requireUser();
  const rows = await load<SubmissionSummary[]>('/submissions');
  return (
    <Page title="My submissions">
      <p>
        <Link href="/submit">Start a new submission</Link>
      </p>
      {rows.length === 0 ? (
        <p className="text-muted">You have not submitted anything yet.</p>
      ) : (
        <Table head={['Reference', 'Title', 'Type', 'Section', 'Status', 'Submitted']}>
          {rows.map((s) => (
            <tr key={s.id} className="border-b border-stone">
              <td className="px-2 py-1">{s.reference ?? 'Draft'}</td>
              <td className="px-2 py-1">
                <Link href={s.stage === 'incomplete' ? `/submissions/${s.id}/edit` : `/submissions/${s.id}`}>
                  {s.title || 'Untitled draft'}
                </Link>
              </td>
              <td className="px-2 py-1">{ARTICLE_TYPE_LABELS[s.article_type]}</td>
              <td className="px-2 py-1">{s.section_title}</td>
              <td className="px-2 py-1">
                <Badge>{label(s.stage)}</Badge>
              </td>
              <td className="px-2 py-1">{formatDate(s.submitted_at)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Page>
  );
}
