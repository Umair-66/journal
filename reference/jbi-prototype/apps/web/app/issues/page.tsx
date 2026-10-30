import Link from 'next/link';
import { PageHead } from '@/components/Page';
import { serverApi } from '@/lib/api';
export const metadata = { title: 'Volumes and issues' };
export default async function Page() {
  const issues = (await serverApi<any[]>('/public/issues')) || [];
  const vols = Array.from(new Set(issues.map((i) => i.volume)));
  return <>
    <PageHead eyebrow="Articles" title="Volumes and issues" />
    <div className="wrap page-pad" style={{ display: 'grid', gap: 18, maxWidth: 900 }}>
      {vols.length ? vols.map((v) => <section className="panel" key={v}><h2>Volume {v} ({issues.find((i) => i.volume === v)?.year})</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>{issues.filter((i) => i.volume === v).map((i) => <li key={`${v}-${i.issue}`}><Link href={`/articles?volume=${v}${i.issue ? `&issue=${i.issue}` : ''}`}>{i.issue ? `Issue ${i.issue}` : 'Articles'}</Link> <span className="muted">· {i.n} {i.n === 1 ? 'article' : 'articles'}</span></li>)}</ul></section>)
        : <div className="panel empty">Issues will be listed here once articles are published.</div>}
    </div>
  </>;
}
