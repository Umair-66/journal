import type { Metadata } from 'next';
import Link from 'next/link';
import type { PublicIssueSummary } from '@agriome/shared';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Issue archive' };

export default async function IssuesPage() {
  const issues = await publicGet<PublicIssueSummary[]>('/issues');
  const byYear = new Map<number, PublicIssueSummary[]>();
  for (const i of issues) byYear.set(i.year, [...(byYear.get(i.year) ?? []), i]);
  return (
    <PublicPage title="Issue archive">
      {issues.length === 0 && <p className="text-muted">No issues have been published yet.</p>}
      {[...byYear.entries()].map(([year, list]) => (
        <section key={year} className="space-y-2">
          <h2 className="text-xl font-semibold">{year}</h2>
          <ul className="space-y-1">
            {list.map((i) => (
              <li key={`${i.volume}-${i.number}`}>
                <Link href={`/issues/${i.volume}/${i.number}`}>
                  Vol. {i.volume}, No. {i.number}
                  {i.title ? ` — ${i.title}` : ''}
                </Link>{' '}
                <span className="font-sans text-sm text-muted">
                  ({i.article_count} article{i.article_count === 1 ? '' : 's'}, published{' '}
                  {new Date(i.published_at).toLocaleDateString('en-GB', { dateStyle: 'medium' })})
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </PublicPage>
  );
}
