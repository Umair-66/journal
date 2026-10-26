import type { Metadata } from 'next';
import type { PublicArticleSummary } from '@agriome/shared';
import { ArticleList, PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Search' };

// A plain GET form: works without JavaScript, and results are server-rendered.
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? '').slice(0, 200);
  const results = q ? await publicGet<PublicArticleSummary[]>(`/search?q=${encodeURIComponent(q)}`) : [];
  return (
    <PublicPage title="Search articles">
      <form action="/search" method="get" role="search" className="flex max-w-xl gap-2">
        <label htmlFor="q" className="sr-only">
          Search terms
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Title, abstract, keyword or author"
          className="w-full rounded border border-stone bg-white px-3 py-2"
        />
        <button type="submit" className="rounded bg-field px-4 py-2 text-white">
          Search
        </button>
      </form>
      {q && (
        <section className="space-y-3" aria-live="polite">
          <p className="font-sans text-sm text-muted">
            {results.length} result{results.length === 1 ? '' : 's'} for “{q}”
          </p>
          <ArticleList articles={results} empty="No published articles match." />
        </section>
      )}
    </PublicPage>
  );
}
