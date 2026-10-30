import Link from 'next/link';
import { Arrow } from '@/components/Brand';
import { ArticleItem, Article } from '@/components/ArticleItem';
import { serverApi, getSettings } from '@/lib/api';
import { SUBJECT_AREAS } from '@/lib/constants';

export default async function Home() {
  const [arts, anns, board, s] = await Promise.all([
    serverApi<{ items: Article[] }>('/public/articles?limit=5'),
    serverApi<any[]>('/public/announcements?limit=3'),
    serverApi<any[]>('/public/board'),
    getSettings() as Promise<any>,
  ]);
  const j = s.journal || {};
  const eic = (board || []).find((b) => b.role_group === 'Editor-in-Chief');
  const items = arts?.items || [];
  return (
    <div className="wrap">
      <dl className="glance">
        <div><dt>Editor-in-Chief</dt><dd>{eic ? <Link href="/editorial-board">{eic.name}</Link> : 'To be announced'}</dd></div>
        <div><dt>Publishing model</dt><dd>{j.publishing_model || 'To be confirmed'}</dd></div>
        <div><dt>Publication frequency</dt><dd>{j.frequency || 'To be determined'}</dd></div>
        <div><dt>Journal metrics</dt><dd>Shown once verified</dd></div>
      </dl>
      <div className="home-grid">
        <div style={{ display: 'grid', gap: 24, alignContent: 'start', minWidth: 0 }}>
          <section className="panel"><h2>Aims and scope</h2>
            <p>The <strong>Journal of Bioscience Integration</strong> is an international, multidisciplinary journal advancing scientific knowledge through the integration of biological sciences, agricultural research, biotechnology, environmental science, and biomedical innovation.</p>
            <p className="muted">It welcomes experimental, theoretical, computational, and applied research that improves our understanding of biological systems and addresses challenges in agriculture, human and environmental health, biotechnology, and sustainable development.</p>
            <Link className="more" href="/aims-and-scope">Read more <Arrow /></Link>
          </section>
          <section className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}><h2>Latest articles</h2>{items.length ? <Link className="more" href="/articles">View all articles <Arrow /></Link> : null}</div>
            {items.length ? <div className="alist flat">{items.map((a) => <ArticleItem key={a.id} a={a} />)}</div>
              : <div className="empty">The first articles will appear here once they are published. <Link href="/submit">Submit your manuscript</Link> for the inaugural issue.</div>}
          </section>
          <section className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}><h2>Journal updates</h2><Link className="more" href="/updates">View all updates <Arrow /></Link></div>
            <div className="upd">{(anns || []).map((u) => <article key={u.id}><time>{u.published_at}</time><h3>{u.title}</h3><p className="muted" style={{ fontSize: '.9rem' }}>{u.body}</p></article>)}</div>
          </section>
          <section className="panel"><h2>About this journal</h2>
            <div className="tbl-wrap" style={{ border: 0 }}><table className="about-tbl"><tbody>
              {[['Journal title', 'Journal of Bioscience Integration'], ['Abbreviation', j.abbreviation], ['Electronic ISSN', j.issn_online], ['Print ISSN', j.issn_print], ['Publisher', j.publisher], ['Journal history', `Launched ${j.launch_year || ''}`]].map(([k, v]) => <tr key={k}><th>{k}</th><td>{v || 'To be confirmed'}</td></tr>)}
            </tbody></table></div>
          </section>
        </div>
        <aside style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
          <div className="side-box"><h3>Submit your manuscript</h3><p className="muted" style={{ fontSize: '.9rem' }}>{s.submissions_open === false ? 'Online submission is currently closed.' : 'Create an account and submit online. Check the guidelines and checklist first.'}</p>
            <Link className="btn btn-p" href="/submit">Submit manuscript</Link>
            <ul><li><Link href="/submission-guidelines">Submission guidelines</Link></li><li><Link href="/article-types">Article types</Link></li><li><Link href="/ethics">Publication ethics</Link></li>{s.show_fees_page !== false ? <li><Link href="/fees">Publication fees</Link></li> : null}</ul></div>
          {eic ? <div className="side-box"><h3>Editor-in-Chief</h3><div className="person-line">{eic.photo_file_id ? <img className="board-photo" src={`/api/files/${eic.photo_file_id}?inline=1`} alt="" style={{ width: 44, height: 44 }} /> : <div className="avatar">{initials(eic.name)}</div>}<div><strong style={{ display: 'block' }}>{eic.name}</strong><span className="muted" style={{ fontSize: '.86rem' }}>{eic.affiliation}</span></div></div><Link href="/editorial-board" style={{ fontSize: '.9rem', fontWeight: 600 }}>View editorial board</Link></div> : null}
          <div className="side-box"><h3>Subject areas</h3><ul>{SUBJECT_AREAS.map((x) => <li key={x}><Link href={`/articles?area=${encodeURIComponent(x)}`}>{x}</Link></li>)}</ul></div>
          <div className="side-box"><h3>Indexing</h3><p className="muted" style={{ fontSize: '.88rem' }}>Indexing statements and badges are displayed only once acceptance is confirmed.</p><Link href="/indexing" style={{ fontSize: '.9rem', fontWeight: 600 }}>Indexing status</Link></div>
        </aside>
      </div>
    </div>
  );
}
function initials(n: string) { return n.replace(/^(Dr|Prof)\.?\s+/i, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase(); }
