import Link from 'next/link';
export type Article = { id: string; slug: string; title: string; article_type: string; authors: { name: string; affiliation?: string; orcid?: string }[]; published_at: string; volume?: number; issue?: number; pages?: string; doi?: string; pdf_file_id?: string; abstract?: string };
export function ArticleItem({ a }: { a: Article }) {
  return (
    <div className="aitem">
      <div className="meta"><span className="atype">{a.article_type}</span></div>
      <h3><Link href={`/articles/${a.slug}`}>{a.title}</Link></h3>
      <div className="au">{a.authors.map((x) => x.name).join(', ')}</div>
      <div className="meta"><span>Published: {a.published_at}</span>{a.volume ? <><span>·</span><span>Volume {a.volume}{a.issue ? `, Issue ${a.issue}` : ''}{a.pages ? `, pp. ${a.pages}` : ''}</span></> : null}{a.doi ? <><span>·</span><span className="mono">doi:{a.doi}</span></> : null}</div>
      <div className="links"><Link href={`/articles/${a.slug}`}>Abstract and full text</Link>{a.pdf_file_id ? <a href={`/api/files/${a.pdf_file_id}`}>Download PDF</a> : null}</div>
    </div>
  );
}
