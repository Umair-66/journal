import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { serverApi } from '@/lib/api';
import { CiteBox } from './Cite';

async function load(slug: string) { return serverApi<any>(`/public/articles/${encodeURIComponent(slug)}`); }
const SITE = process.env.SITE_URL || 'http://localhost:3000';

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const a = await load(params.slug);
  if (!a) return { title: 'Article not found' };
  const other: Record<string, string | string[]> = {
    citation_title: a.title, citation_journal_title: 'Journal of Bioscience Integration', citation_publication_date: a.published_at?.replace(/-/g, '/'),
    citation_author: a.authors.map((x: any) => x.name), citation_abstract_html_url: `${SITE}/articles/${a.slug}`,
  };
  if (a.volume) other.citation_volume = String(a.volume);
  if (a.issue) other.citation_issue = String(a.issue);
  if (a.pages) { const [f, l] = String(a.pages).split(/[-–]/); other.citation_firstpage = f; if (l) other.citation_lastpage = l; }
  if (a.doi) other.citation_doi = a.doi;
  if (a.pdf_file_id) other.citation_pdf_url = `${SITE}/api/files/${a.pdf_file_id}`;
  if (a.keywords) other.citation_keywords = a.keywords;
  return { title: a.title, description: a.abstract.slice(0, 300), alternates: { canonical: `/articles/${a.slug}` }, other, openGraph: { type: 'article', title: a.title, description: a.abstract.slice(0, 300) } };
}

export default async function Page({ params }: { params: { slug: string } }) {
  const a = await load(params.slug);
  if (!a) notFound();
  const affs: string[] = Array.from(new Set(a.authors.map((x: any) => x.affiliation).filter(Boolean)));
  const ld = { '@context': 'https://schema.org', '@type': 'ScholarlyArticle', headline: a.title, abstract: a.abstract, datePublished: a.published_at, author: a.authors.map((x: any) => ({ '@type': 'Person', name: x.name, affiliation: x.affiliation || undefined })), isPartOf: { '@type': 'Periodical', name: 'Journal of Bioscience Integration' }, ...(a.doi ? { identifier: `https://doi.org/${a.doi}` } : {}) };
  const meta: [string, string][] = [['Received', a.received_at], ['Accepted', a.accepted_at], ['Published', a.published_at], ['Citation', a.volume ? `JBI ${a.published_at?.slice(0, 4)}; ${a.volume}${a.issue ? `(${a.issue})` : ''}${a.pages ? `: ${a.pages}` : ''}` : ''], ['DOI', a.doi], ['Licence', a.license], ['Access', a.access_status]].filter((r) => r[1]) as [string, string][];
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
    <section className="pagehead"><div className="wrap"><div className="art-head">
      <span className="eyebrow" style={{ color: 'var(--muted)' }}>{a.article_type} · {a.subject_area}</span>
      <h1 style={{ fontSize: 'clamp(1.6rem,1.2rem + 1.6vw,2.3rem)', maxWidth: '34ch' }}>{a.title}</h1>
      <div className="authors">{a.authors.map((x: any, i: number) => <span key={i}>{i ? ', ' : ''}{x.name}{x.affiliation ? <sup>{affs.indexOf(x.affiliation) + 1}</sup> : null}{x.corresponding ? <sup>*</sup> : null}{x.orcid ? <> <a href={`https://orcid.org/${x.orcid}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: '.75rem' }}>ORCID</a></> : null}</span>)}</div>
      {affs.length ? <div className="affs">{affs.map((x, i) => <span key={x}><sup>{i + 1}</sup> {x}</span>)}</div> : null}
      <dl className="metagrid">{meta.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{k === 'DOI' ? <a href={`https://doi.org/${v}`}>{v}</a> : v}</dd></div>)}</dl>
    </div></div></section>
    <div className="wrap layout">
      <article className="panel prose" style={{ maxWidth: 'none' }}>
        <section style={{ display: 'grid', gap: 12 }}><h2 id="abstract">Abstract</h2><p className="prose-body">{a.abstract}</p>
          {a.keywords ? <><h3>Keywords</h3><div className="kw">{a.keywords.split(/[,;]\s*/).filter(Boolean).map((k: string) => <span key={k}>{k}</span>)}</div></> : null}</section>
        {a.body ? <section style={{ display: 'grid', gap: 12 }}><h2 id="full-text">Full text</h2><div className="prose-body">{a.body}</div></section> : null}
        {a.declarations ? <section style={{ display: 'grid', gap: 12 }}><h2 id="declarations">Declarations</h2><div className="prose-body">{a.declarations}</div></section> : null}
        {a.references_text ? <section style={{ display: 'grid', gap: 12 }}><h2 id="references">References</h2><ol className="refs">{a.references_text.split(/\n+/).filter((l: string) => l.trim()).map((l: string, i: number) => <li key={i}>{l.replace(/^\s*\[?\d+[\].)]\s*/, '')}</li>)}</ol></section> : null}
      </article>
      <aside className="rail">
        <div className="box" style={{ display: 'grid', gap: 10 }}><h4>Article tools</h4>
          {a.pdf_file_id ? <a className="btn btn-p" href={`/api/files/${a.pdf_file_id}`}>Download PDF</a> : <p className="muted" style={{ fontSize: '.86rem' }}>PDF not yet available.</p>}
          <CiteBox a={a} />
        </div>
        <div className="box"><h4>Section</h4><p style={{ fontSize: '.9rem' }}><Link href={`/articles?area=${encodeURIComponent(a.subject_area)}`}>{a.subject_area}</Link></p></div>
        <div className="box"><h4>Metrics</h4><p className="muted" style={{ fontSize: '.86rem' }}>Only verified metrics are displayed.</p></div>
      </aside>
    </div>
  </>;
}
