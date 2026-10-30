import Link from 'next/link';
import { PageHead } from '@/components/Page';
import { ArticleItem, Article } from '@/components/ArticleItem';
import { serverApi } from '@/lib/api';
import { ARTICLE_TYPES, SUBJECT_AREAS } from '@/lib/constants';
export const metadata = { title: 'All articles' };

export default async function Page({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { q = '', type = '', area = '', volume = '', issue = '', page = '1', focus } = searchParams;
  const qs = new URLSearchParams({ limit: '20', page });
  if (q) qs.set('q', q); if (type) qs.set('type', type); if (area) qs.set('area', area); if (volume) qs.set('volume', volume); if (issue) qs.set('issue', issue);
  const data = (await serverApi<{ total: number; items: Article[]; page: number; limit: number }>('/public/articles?' + qs)) || { total: 0, items: [], page: 1, limit: 20 };
  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  const link = (p: number) => { const n = new URLSearchParams(qs); n.delete('limit'); n.set('page', String(p)); return '/articles?' + n; };
  return <>
    <PageHead eyebrow="Articles" title={volume ? `Volume ${volume}${issue ? `, Issue ${issue}` : ''}` : 'All articles'} />
    <div className="wrap page-pad" style={{ paddingTop: 20 }}>
      <form className="panel" method="get" action="/articles" style={{ marginBottom: 20 }}>
        <div className="searchbar" style={{ margin: 0, flexWrap: 'wrap' }}>
          <label htmlFor="q" className="sr">Search articles</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Search titles, authors, keywords, abstracts" autoFocus={!!focus} style={{ minWidth: 220 }} />
          <label htmlFor="type" className="sr">Article type</label>
          <select id="type" name="type" defaultValue={type}><option value="">All article types</option>{ARTICLE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <label htmlFor="area" className="sr">Subject area</label>
          <select id="area" name="area" defaultValue={area}><option value="">All subject areas</option>{SUBJECT_AREAS.map((t) => <option key={t}>{t}</option>)}</select>
          {volume ? <input type="hidden" name="volume" value={volume} /> : null}{issue ? <input type="hidden" name="issue" value={issue} /> : null}
          <button className="btn btn-p" type="submit">Search</button>
        </div>
      </form>
      <p className="muted" style={{ fontSize: '.9rem', marginBottom: 10 }}>{data.total} {data.total === 1 ? 'article' : 'articles'}{q || type || area ? <> · <Link href="/articles">Clear filters</Link></> : null}</p>
      <div className="panel">
        {data.items.length ? <div className="alist flat">{data.items.map((a) => <ArticleItem key={a.id} a={a} />)}</div> : <div className="empty">{q || type || area ? 'No articles match these filters.' : 'No articles have been published yet.'}</div>}
      </div>
      {pages > 1 ? <div className="pager">{data.page > 1 ? <Link className="btn btn-o btn-s" href={link(data.page - 1)}>Previous</Link> : null}<span className="muted" style={{ alignSelf: 'center' }}>Page {data.page} of {pages}</span>{data.page < pages ? <Link className="btn btn-o btn-s" href={link(data.page + 1)}>Next</Link> : null}</div> : null}
    </div>
  </>;
}
