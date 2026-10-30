import { PageHead } from '@/components/Page';
import { serverApi } from '@/lib/api';
import { BOARD_GROUPS } from '@/lib/constants';
export const metadata = { title: 'Editorial board' };
const ini = (n: string) => n.replace(/^(Dr|Prof)\.?\s+/i, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export default async function Page() {
  const board = (await serverApi<any[]>('/public/board')) || [];
  const groups = Array.from(new Set([...BOARD_GROUPS.filter((g) => board.some((b) => b.role_group === g)), ...board.map((b) => b.role_group)]));
  return <>
    <PageHead eyebrow="About this journal" title="Editorial board" lead="Editors and advisors with expertise across the journal’s subject areas." />
    <div className="wrap page-pad" style={{ display: 'grid', gap: 30 }}>
      {groups.map((g, gi) => <section key={g} style={{ display: 'grid', gap: 14 }}>
        <h2 style={{ fontSize: '1.3rem' }}>{g}</h2>
        <div className="grid2">{board.filter((b) => b.role_group === g).map((p, pi) => <div className="card person" key={p.id}>
          {p.photo_file_id ? <img className="board-photo" src={`/api/files/${p.photo_file_id}?inline=1`} alt={`Photo of ${p.name}`} /> : <div className={'avatar ' + ['', 'c2', 'c3'][(gi + pi) % 3]}>{ini(p.name)}</div>}
          <div style={{ display: 'grid', gap: 3, minWidth: 0 }}>
            <h3>{p.profile_url ? <a href={p.profile_url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>{p.name}</a> : p.name}</h3>
            {p.affiliation ? <p style={{ fontSize: '.9rem', color: 'var(--ink)' }}>{p.affiliation}{p.country ? `, ${p.country}` : ''}</p> : null}
            {p.expertise ? <p style={{ fontSize: '.86rem' }}>{p.expertise}</p> : null}
            {p.bio ? <p style={{ fontSize: '.84rem' }}>{p.bio}</p> : null}
          </div></div>)}</div>
      </section>)}
      {!board.length ? <div className="panel empty">The editorial board will be listed here as appointments are confirmed.</div> : null}
    </div>
  </>;
}
