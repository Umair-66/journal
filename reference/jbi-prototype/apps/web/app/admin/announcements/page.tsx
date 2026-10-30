'use client';
import { useState } from 'react';
import { Portal, useLoad, useToast, Modal } from '@/components/Portal';
import { Note } from '@/components/Brand';
import { api } from '@/lib/client';
function Anns() {
  const { data, error, reload } = useLoad<any[]>('/admin/announcements'); const { toast, node } = useToast();
  const [edit, setEdit] = useState<any>(null); const [err, setErr] = useState('');
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(''); const f = new FormData(e.currentTarget);
    const body = { title: f.get('title'), body: f.get('body'), published_at: f.get('date') || undefined, visible: !!f.get('visible') };
    try { edit.id ? await api('PUT', `/admin/announcements/${edit.id}`, body) : await api('POST', '/admin/announcements', body); setEdit(null); toast('Saved'); reload(); } catch (x: any) { setErr(x.message); }
  }
  if (error) return <Note>{error}</Note>;
  if (!data) return <p className="muted">Loading…</p>;
  return <>{node}
    <div><button className="btn btn-p" onClick={() => setEdit({ title: '', body: '', published_at: new Date().toISOString().slice(0, 10), visible: true })}>New announcement</button></div>
    <div className="tbl-wrap"><table><thead><tr><th>Date</th><th>Title</th><th>Visible</th><th></th></tr></thead><tbody>
      {data.map((a) => <tr key={a.id}><td className="mono">{a.published_at}</td><td>{a.title}</td><td>{a.visible ? 'Yes' : 'No'}</td><td style={{ whiteSpace: 'nowrap' }}><button className="btn btn-o btn-s" onClick={() => setEdit(a)}>Edit</button>{' '}<button className="btn btn-d btn-s" onClick={async () => { await api('DELETE', `/admin/announcements/${a.id}`); toast('Deleted'); reload(); }}>Delete</button></td></tr>)}
    </tbody></table></div>
    {edit ? <Modal title={edit.id ? 'Edit announcement' : 'New announcement'} onClose={() => setEdit(null)}>
      <form className="form" style={{ maxWidth: 'none' }} onSubmit={save}>
        <label htmlFor="an-t">Title<input id="an-t" name="title" defaultValue={edit.title} required /></label>
        <label htmlFor="an-b">Text<textarea id="an-b" name="body" defaultValue={edit.body} required style={{ minHeight: 140 }} /></label>
        <label htmlFor="an-d">Date<input id="an-d" name="date" type="date" defaultValue={edit.published_at} /></label>
        <label className="check" htmlFor="an-v"><input type="checkbox" id="an-v" name="visible" defaultChecked={edit.visible} /> Visible on the website</label>
        {err ? <p className="err">{err}</p> : null}<div><button className="btn btn-p">Save</button></div></form></Modal> : null}
  </>;
}
export default function Page() { return <Portal title="Announcements" need={['admin']}><Anns /></Portal>; }
