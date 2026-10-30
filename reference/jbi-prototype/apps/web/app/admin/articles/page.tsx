'use client';
import Link from 'next/link';
import { Portal, useLoad, useToast } from '@/components/Portal';
import { Note, StatusPill } from '@/components/Brand';
import { api } from '@/lib/client';
function List() {
  const { data, error, reload } = useLoad<any[]>('/admin/articles'); const { toast, node } = useToast();
  if (error) return <Note>{error}</Note>;
  if (!data) return <p className="muted">Loading…</p>;
  return <>{node}{data.length ? <div className="tbl-wrap"><table><thead><tr><th>Article</th><th>Published</th><th>PDF</th><th>Status</th><th></th></tr></thead><tbody>
    {data.map((a) => <tr key={a.id}><td><Link href={`/articles/${a.slug}`}>{a.title}</Link><div className="muted" style={{ fontSize: '.78rem' }}>{a.article_type}{a.volume ? ` · Vol ${a.volume}${a.issue ? `(${a.issue})` : ''}` : ''}</div></td><td className="mono">{a.published_at}</td><td>{a.pdf_file_id ? 'Yes' : <span className="muted">No</span>}</td><td><StatusPill s={a.status} /></td>
      <td style={{ whiteSpace: 'nowrap' }}><Link className="btn btn-o btn-s" href={`/admin/articles/${a.id}`}>Edit</Link>{' '}<button className={'btn btn-s ' + (a.status === 'published' ? 'btn-d' : 'btn-o')} onClick={async () => { await api('PUT', `/admin/articles/${a.id}/status`, { status: a.status === 'published' ? 'suspended' : 'published' }); toast(a.status === 'published' ? 'Article suspended and hidden' : 'Article restored'); reload(); }}>{a.status === 'published' ? 'Suspend' : 'Restore'}</button></td></tr>)}
  </tbody></table></div> : <div className="panel empty">No articles yet. Articles are created when an editor publishes an accepted manuscript, or you can add one directly.</div>}</>;
}
export default function Page() { return <Portal title="Articles" need={['admin']} actions={<Link className="btn btn-p btn-s" href="/admin/articles/new">Add article</Link>}><List /></Portal>; }
