import { PageHead } from '@/components/Page';
import { serverApi } from '@/lib/api';
export const metadata = { title: 'Journal updates' };
export default async function Page() {
  const anns = (await serverApi<any[]>('/public/announcements?limit=100')) || [];
  return <>
    <PageHead eyebrow="Journal updates" title="Journal updates" lead="News and announcements from the editorial office." />
    <div className="wrap page-pad"><div className="panel" style={{ maxWidth: 840 }}>
      {anns.length ? <div className="upd">{anns.map((u) => <article key={u.id}><time>{u.published_at}</time><h3>{u.title}</h3><p className="prose-body" style={{ fontSize: '.94rem' }}>{u.body}</p></article>)}</div> : <div className="empty">No announcements yet.</div>}
    </div></div>
  </>;
}
