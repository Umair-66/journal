import Link from 'next/link';
import { ARTICLE_TYPE_LABELS, NOTICE_LABELS, type NoticeKind, type PublicArticleSummary } from '@agriome/shared';

export function authorLine(authors: { given_name: string; family_name: string }[]): string {
  return authors.map((a) => `${a.given_name} ${a.family_name}`).join(', ');
}

export function doiLink(doi: string) {
  return (
    <a href={`https://doi.org/${doi}`} className="font-sans text-sm">
      https://doi.org/{doi}
    </a>
  );
}

export function kindLabel(a: Pick<PublicArticleSummary, 'kind' | 'article_type'>): string {
  if (a.kind !== 'article') return NOTICE_LABELS[a.kind as NoticeKind];
  return a.article_type ? ARTICLE_TYPE_LABELS[a.article_type] : 'Article';
}

export function ArticleList({
  articles,
  empty,
  heading = 'h2',
}: {
  articles: PublicArticleSummary[];
  empty?: string;
  // The level for article titles: h2 directly under the page h1, h3 inside a section.
  heading?: 'h2' | 'h3';
}) {
  const Title = heading;
  if (articles.length === 0) return <p className="text-muted">{empty ?? 'No articles yet.'}</p>;
  return (
    <ol className="space-y-5">
      {articles.map((a) => (
        <li key={a.slug} className="space-y-1">
          <p className="font-sans text-xs uppercase tracking-wide text-muted">
            {kindLabel(a)}
            {a.section ? ` · ${a.section}` : ''}
            {a.retracted ? ' · Retracted' : ''}
          </p>
          <Title className="text-lg font-semibold leading-snug">
            <Link href={`/articles/${a.slug}`} className="text-ink no-underline hover:underline">
              {a.title}
            </Link>
          </Title>
          {a.authors.length > 0 && <p className="text-sm">{authorLine(a.authors)}</p>}
          <p className="font-sans text-xs text-muted">
            {a.volume !== null ? `Vol. ${a.volume}, No. ${a.issue}` : 'Online first'}
            {a.first_page !== null ? `, pp. ${a.first_page}–${a.last_page}` : ''} · Published{' '}
            {new Date(a.published_at).toLocaleDateString('en-GB', { dateStyle: 'medium' })}
            {a.doi ? ` · doi:${a.doi}` : ''}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function PublicPage({ title, children, eyebrow }: { title: string; children: React.ReactNode; eyebrow?: string }) {
  return (
    <article className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      {eyebrow && <p className="font-sans text-xs uppercase tracking-wide text-muted">{eyebrow}</p>}
      <h1 className="text-3xl font-semibold leading-tight">{title}</h1>
      {children}
    </article>
  );
}
