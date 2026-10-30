import Link from 'next/link';
import { PageHead } from '@/components/Page';
import { ArticleItem } from '@/components/ArticleItem';
import { serverApi } from '@/lib/api';
export const metadata = { title: 'Current issue' };
export default async function Page() {
  const issues = (await serverApi<any[]>('/public/issues')) || [];
  const cur = issues[0];
  const data = cur ? await serverApi<any>(`/public/articles?limit=100&volume=${cur.volume}${cur.issue ? `&issue=${cur.issue}` : ''}`) : null;
  return <>
    <PageHead eyebrow="Articles" title={cur ? `Volume ${cur.volume}${cur.issue ? `, Issue ${cur.issue}` : ''}` : 'Current issue'} lead={cur ? `${cur.n} ${cur.n === 1 ? 'article' : 'articles'} · ${cur.year}` : undefined} />
    <div className="wrap page-pad">
      <div className="panel">{data?.items?.length ? <div className="alist flat">{data.items.map((a: any) => <ArticleItem key={a.id} a={a} />)}</div> : <div className="empty">The inaugural issue is in preparation. <Link href="/submit">Submit your manuscript</Link>.</div>}</div>
      <p style={{ marginTop: 14 }}><Link href="/issues">All volumes and issues</Link></p>
    </div>
  </>;
}
