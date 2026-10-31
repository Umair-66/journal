import type { Metadata } from 'next';
import Link from 'next/link';
import { JOURNAL_TITLE, NOTICE_LABELS, type CitationInput, type NoticeKind, type PublicArticle } from '@jbi/shared';
import { doiLink, kindLabel } from '@/components/articles';
import { webEnv } from '@/lib/env';
import { publicGet, siteInfo } from '@/lib/public-api';
import { articleScholarTags, asMetaOther } from '@/lib/scholar';
import { CiteThisArticle } from './cite';

export const dynamic = 'force-dynamic';

type Params = Promise<{ slug: string }>;

const load = async (params: Params) => publicGet<PublicArticle>(`/articles/${encodeURIComponent((await params).slug)}`);

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const a = await load(params);
  return {
    title: a.title,
    description: a.abstract?.slice(0, 300) ?? undefined,
    other: asMetaOther(await articleScholarTags(a)),
  };
}

const DECLARATIONS: [keyof NonNullable<PublicArticle['declarations']>, string][] = [
  ['conflict_statement', 'Conflict of interest'],
  ['funding_statement', 'Funding'],
  ['data_statement', 'Data availability'],
  ['ethics_approval', 'Ethics approval'],
  ['biosafety_approval', 'Biosafety approval'],
  ['ai_disclosure', 'Use of generative AI'],
];

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { dateStyle: 'long' }) : '—');

// What "Cite this article" is built from. An ISSN is left out until a real
// one is assigned.
async function citation(a: PublicArticle): Promise<CitationInput> {
  const site = await siteInfo();
  const issn = site?.issn_online && site.issn_online !== '0000-0000' ? site.issn_online : null; // preflight-allow: the placeholder is never cited
  return {
    title: a.title,
    authors: a.authors,
    year: a.year ?? new Date(a.published_at).getUTCFullYear(),
    journal: JOURNAL_TITLE,
    volume: a.volume,
    issue: a.issue,
    first_page: a.first_page,
    last_page: a.last_page,
    doi: a.doi,
    url: `${webEnv().NEXT_PUBLIC_SITE_URL}/articles/${a.slug}`,
    issn,
    keywords: a.keywords,
  };
}

export default async function ArticlePage({ params }: { params: Params }) {
  const a = await load(params);
  const cite = await citation(a);
  const retraction = a.notices.find((n) => n.kind === 'retraction');
  const concern = a.notices.find((n) => n.kind === 'expression_of_concern');

  return (
    <article className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      {a.retracted_at && (
        <div role="alert" data-testid="retraction-banner" className="border-4 border-danger bg-danger/10 p-4 font-sans text-danger">
          <p className="text-lg font-bold uppercase tracking-wide">Retracted</p>
          <p>
            This article was retracted on {fmt(a.retracted_at)}. It remains online for the record.
            {retraction && (
              <>
                {' '}See the <Link href={`/articles/${retraction.slug}`}>retraction notice</Link>.
              </>
            )}
          </p>
        </div>
      )}
      {a.concern_at && !a.retracted_at && (
        <div role="alert" data-testid="concern-banner" className="border-4 border-wheat bg-wheat/10 p-4 font-sans">
          <p className="font-bold">Expression of concern</p>
          <p>
            The editors have raised concerns about this article.
            {concern && (
              <>
                {' '}See the <Link href={`/articles/${concern.slug}`}>expression of concern</Link>.
              </>
            )}
          </p>
        </div>
      )}

      <header className="space-y-2">
        <p className="font-sans text-xs uppercase tracking-wide text-muted">
          {kindLabel(a)}
          {a.section ? ` · ${a.section}` : ''}
        </p>
        <h1 className={`text-3xl font-semibold leading-tight ${a.retracted_at ? 'line-through decoration-danger/60' : ''}`}>
          {a.title}
        </h1>
        {a.authors.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {a.authors.map((au) => (
              <li key={au.orcid}>
                {au.given_name} {au.family_name}
                {au.is_corresponding ? '*' : ''}{' '}
                <a href={`https://orcid.org/${au.orcid}`} className="font-sans text-xs" aria-label={`ORCID of ${au.given_name} ${au.family_name}`}>
                  ORCID
                </a>
              </li>
            ))}
          </ul>
        )}
        {a.authors.length > 0 && (
          <p className="text-sm text-muted">{[...new Set(a.authors.map((au) => au.affiliation))].join('; ')}</p>
        )}
      </header>

      <dl className="grid gap-x-6 gap-y-1 font-sans text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-muted">DOI</dt>
        <dd>{a.doi ? doiLink(a.doi) : 'Not yet assigned'}</dd>
        <dt className="text-muted">Published</dt>
        <dd>
          {fmt(a.published_at)}
          {a.volume !== null
            ? ` · Vol. ${a.volume}, No. ${a.issue} (${a.year})${a.first_page !== null ? `, pp. ${a.first_page}–${a.last_page}` : ''}`
            : ' · Online first'}
        </dd>
        {a.received_at && (
          <>
            <dt className="text-muted">Received / accepted</dt>
            <dd>
              {fmt(a.received_at)} / {fmt(a.accepted_at)}
            </dd>
          </>
        )}
        {/* Per article, and only once set (R5). */}
        {a.licence && (
          <>
            <dt className="text-muted">Licence</dt>
            <dd data-testid="licence">
              {a.licence === 'CC BY 4.0' ? (
                <a href="https://creativecommons.org/licenses/by/4.0/" rel="license noopener noreferrer">
                  Creative Commons Attribution 4.0 (CC BY 4.0)
                </a>
              ) : (
                a.licence
              )}
            </dd>
          </>
        )}
      </dl>

      {a.galley_url && (
        <p>
          <a href={a.galley_url} className="inline-block rounded bg-field px-4 py-2 font-sans text-sm text-sheet no-underline">
            Download PDF
          </a>
        </p>
      )}

      {a.concerns && (
        <p className="font-sans text-sm">
          This notice concerns: <Link href={`/articles/${a.concerns.slug}`}>{a.concerns.title}</Link>
          {a.concerns.doi ? ` (doi:${a.concerns.doi})` : ''}
        </p>
      )}

      {a.abstract && (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold">Abstract</h2>
          <p className="max-w-3xl leading-relaxed">{a.abstract}</p>
          {a.keywords.length > 0 && <p className="text-sm text-muted">Keywords: {a.keywords.join('; ')}</p>}
        </section>
      )}

      {a.notice_text && (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold">{NOTICE_LABELS[a.kind as NoticeKind]}</h2>
          <p className="max-w-3xl whitespace-pre-line leading-relaxed">{a.notice_text}</p>
        </section>
      )}

      <CiteThisArticle citation={cite} />

      {a.notices.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold">Notices</h2>
          <ul className="list-disc pl-6">
            {a.notices.map((n) => (
              <li key={n.slug}>
                <Link href={`/articles/${n.slug}`}>{n.title}</Link> ({NOTICE_LABELS[n.kind as NoticeKind]}, {fmt(n.published_at)})
              </li>
            ))}
          </ul>
        </section>
      )}

      {a.declarations && (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold">Declarations</h2>
          <dl className="max-w-3xl space-y-2 text-sm">
            {DECLARATIONS.map(([key, name]) => (
              <div key={key}>
                <dt className="font-semibold">{name}</dt>
                <dd>{a.declarations![key] ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  );
}
