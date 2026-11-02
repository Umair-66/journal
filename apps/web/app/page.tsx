import Link from 'next/link';
import type { PublicArticleSummary, PublicIssue } from '@jbi/shared';
import { ArticleList } from '@/components/articles';
import { publicGet, siteInfo } from '@/lib/public-api';

// Every public page is server-rendered per request: Google Scholar and DOAJ
// crawl HTML, not JavaScript.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [home, site] = await Promise.all([
    publicGet<{ latest_issue: PublicIssue | null; recent: PublicArticleSummary[] }>('/home'),
    siteInfo(),
  ]);
  const onlineFirst = home.recent.filter((a) => a.volume === null);
  const jbi = site?.journal.slug === 'jbi';
  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-8">
      <section className="space-y-3">
        <h1 className="text-3xl font-semibold leading-tight">{site?.journal.name ?? 'Journal'}</h1>
        <p className="max-w-3xl text-lg">
          {jbi
            ? 'An international, multidisciplinary scholarly journal dedicated to integrating the biological sciences.'
            : 'A peer-reviewed scholarly journal.'}{' '}
          Peer review by at least two independent reviewers.
        </p>
        <p className="flex flex-wrap gap-4 font-sans text-sm">
          <Link href="/submit">Submit a manuscript</Link>
          <Link href="/about/aims-and-scope">Aims and scope</Link>
          <Link href="/for-authors/guidelines">Submission guidelines</Link>
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">
          {home.latest_issue
            ? `Current issue: Vol. ${home.latest_issue.volume}, No. ${home.latest_issue.number} (${home.latest_issue.year})`
            : 'Current issue'}
        </h2>
        {home.latest_issue ? (
          <ArticleList articles={home.latest_issue.articles} heading="h3" />
        ) : (
          <p className="text-muted">The first issue has not been published yet.</p>
        )}
      </section>

      {onlineFirst.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-2xl font-semibold">Online first</h2>
          <ArticleList articles={onlineFirst} heading="h3" />
        </section>
      )}
    </div>
  );
}
