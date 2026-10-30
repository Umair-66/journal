import Link from 'next/link';
import { ARTICLE_TYPE_LABELS, type ArticleType, type SubmissionStage } from '@agriome/shared';
import { Badge, Page, Table, formatDate, label } from '@/components/ui';
import { load, requireUser } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface QueueRow {
  id: string;
  reference: string;
  title: string;
  stage: SubmissionStage;
  article_type: ArticleType;
  section_title: string;
  current_round: number;
  is_in_house: boolean;
  submitted_at: string;
  similarity_total: string | null;
  open_reviews: number;
  submitted_reviews: number;
}

const VIEWS = [
  ['screening', 'Screening'],
  ['review', 'Under review'],
  ['revision', 'Awaiting revision'],
  ['closed', 'Closed'],
] as const;

export default async function EditorialQueuePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireUser();
  const view = (await searchParams).view ?? 'screening';
  const rows = await load<QueueRow[]>(`/editorial/queue?view=${encodeURIComponent(view)}`);
  return (
    <Page title="Editorial">
      <nav className="flex gap-4 text-sm">
        {VIEWS.map(([key, name]) => (
          <Link key={key} href={`?view=${key}`} className={key === view ? 'font-semibold' : ''}>
            {name}
          </Link>
        ))}
        <Link href="/editorial/people" className="ml-auto">
          People
        </Link>
      </nav>
      {rows.length === 0 ? (
        <p className="text-muted">Nothing here.</p>
      ) : (
        <Table head={['Reference', 'Title', 'Section', 'Type', 'Stage', 'Round', 'Reviews', 'Similarity', 'Submitted']}>
          {rows.map((s) => (
            <tr key={s.id} className="border-b border-stone">
              <td className="px-2 py-1">
                {s.reference} {s.is_in_house && <Badge>in-house</Badge>}
              </td>
              <td className="px-2 py-1">
                <Link href={`/editorial/submissions/${s.id}`}>{s.title}</Link>
              </td>
              <td className="px-2 py-1">{s.section_title}</td>
              <td className="px-2 py-1">{ARTICLE_TYPE_LABELS[s.article_type]}</td>
              <td className="px-2 py-1">
                <Badge>{label(s.stage)}</Badge>
              </td>
              <td className="px-2 py-1">{s.current_round}</td>
              <td className="px-2 py-1">
                {s.submitted_reviews} in / {s.open_reviews} open
              </td>
              <td className="px-2 py-1">{s.similarity_total === null ? '—' : `${Number(s.similarity_total)}%`}</td>
              <td className="px-2 py-1">{formatDate(s.submitted_at)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Page>
  );
}
