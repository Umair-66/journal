'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Portal, useLoad, useUser } from '@/components/Portal';
import { Note, StatusPill } from '@/components/Brand';
import { api } from '@/lib/client';

function Verify() {
  const { user } = useUser(); const sp = useSearchParams(); const [sent, setSent] = useState(false);
  if (user.email_verified) return sp.get('verify') ? null : null;
  return <Note>Please confirm your email address. We sent a link to <strong>{user.email}</strong>. <button className="btn btn-o btn-s" style={{ marginLeft: 8 }} disabled={sent} onClick={() => api('POST', '/auth/resend-verification').then(() => setSent(true))}>{sent ? 'Link sent' : 'Resend link'}</button></Note>;
}
function List() {
  const { data, error } = useLoad<any[]>('/submissions');
  if (error) return <Note>{error}</Note>;
  if (!data) return <p className="muted">Loading…</p>;
  const n = (s: string[]) => data.filter((x) => s.includes(x.status)).length;
  return <>
    <div className="stats">{[[data.filter((x) => x.status !== 'draft').length, 'Submitted manuscripts'], [n(['submitted', 'with_editor', 'under_review', 'revised']), 'In progress'], [n(['revision_requested']), 'Action needed'], [n(['published']), 'Published']].map(([v, l]) => <div className="stat" key={l as string}><b>{v}</b><span>{l}</span></div>)}</div>
    {data.length ? <div className="tbl-wrap"><table><thead><tr><th>Manuscript</th><th>Updated</th><th>Status</th><th></th></tr></thead><tbody>
      {data.map((s) => <tr key={s.id}><td><span className="mono muted">{s.code || 'Draft'}</span><div>{s.title || <em className="muted">Untitled draft</em>}</div><div className="muted" style={{ fontSize: '.8rem' }}>{s.article_type}</div></td><td className="mono">{s.updated_at}</td><td><StatusPill s={s.status} /></td>
        <td>{s.status === 'draft' ? <Link className="btn btn-o btn-s" href={`/submit/${s.id}`}>Continue</Link> : <Link className={'btn btn-s ' + (s.status === 'revision_requested' ? 'btn-p' : 'btn-o')} href={`/dashboard/submissions/${s.id}`}>{s.status === 'revision_requested' ? 'Submit revision' : 'View'}</Link>}</td></tr>)}
    </tbody></table></div> : <div className="panel empty">You have not started any submissions yet.</div>}
  </>;
}
export default function Page() {
  return <Portal title="My submissions" actions={<Link className="btn btn-p btn-s" href="/submit">New submission</Link>}><Suspense><Verify /></Suspense><List /></Portal>;
}
