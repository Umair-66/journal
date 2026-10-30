'use client';
import Link from 'next/link';
import { Portal, useLoad } from '@/components/Portal';
import { Note, StatusPill } from '@/components/Brand';
function List() {
  const { data, error } = useLoad<any[]>('/reviews');
  if (error) return <Note>{error}</Note>;
  if (!data) return <p className="muted">Loading…</p>;
  if (!data.length) return <div className="panel empty">You have no review invitations. Editors will invite you by email when a manuscript matches your expertise.</div>;
  return <div className="tbl-wrap"><table><thead><tr><th>Manuscript</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>
    {data.map((r) => <tr key={r.id}><td><span className="mono muted">{r.code} · v{r.round}</span><div>{r.title}</div><div className="muted" style={{ fontSize: '.8rem' }}>{r.subject_area}</div></td><td className="mono">{r.due_date}</td><td><StatusPill s={r.status} /></td><td><Link className={'btn btn-s ' + (r.status === 'invited' || r.status === 'accepted' ? 'btn-p' : 'btn-o')} href={`/reviewer/${r.id}`}>{r.status === 'invited' ? 'Respond' : r.status === 'accepted' ? 'Write review' : 'View'}</Link></td></tr>)}
  </tbody></table></div>;
}
export default function Page() { return <Portal title="Reviewer centre" need={['reviewer', 'editor', 'admin']}><Note>Reviews are single-anonymised: you see the manuscript but not the authors, and authors do not see your name. Keep all materials confidential.</Note><List /></Portal>; }
