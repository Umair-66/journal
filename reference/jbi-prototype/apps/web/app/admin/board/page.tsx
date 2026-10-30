'use client';
import { useState } from 'react';
import { Portal, useLoad, useToast, Modal } from '@/components/Portal';
import { Note } from '@/components/Brand';
import { api } from '@/lib/client';
import { BOARD_GROUPS } from '@/lib/constants';
const blank = { role_group: 'Editorial Board Member', name: '', affiliation: '', country: '', expertise: '', bio: '', profile_url: '', ord: 50, visible: true };
function Board() {
  const { data, error, reload } = useLoad<any[]>('/admin/board'); const { toast, node } = useToast();
  const [edit, setEdit] = useState<any>(null); const [err, setErr] = useState('');
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(''); const f = new FormData(e.currentTarget);
    const body = { role_group: f.get('role_group'), name: f.get('name'), affiliation: f.get('affiliation') || '', country: f.get('country') || '', expertise: f.get('expertise') || '', bio: f.get('bio') || '', profile_url: f.get('profile_url') || '', ord: Number(f.get('ord') || 0), visible: !!f.get('visible') };
    try {
      const r = edit.id ? await api('PUT', `/admin/board/${edit.id}`, body) : await api('POST', '/admin/board', body);
      const photo = (f.get('photo') as File | null);
      if (photo && photo.size) { const fd = new FormData(); fd.append('file', photo); await api('POST', `/admin/board/${r.id}/photo`, fd); }
      setEdit(null); toast('Board member saved'); reload();
    } catch (x: any) { setErr(x.message); }
  }
  if (error) return <Note>{error}</Note>;
  if (!data) return <p className="muted">Loading…</p>;
  return <>{node}
    <Note>Members appear on the public Editorial Board page grouped by role, in the order of their “Order” number. Untick “Visible” to hide someone until their appointment is confirmed.</Note>
    <div><button className="btn btn-p" onClick={() => { setErr(''); setEdit({ ...blank }); }}>Add board member</button></div>
    <div className="tbl-wrap"><table><thead><tr><th>Order</th><th>Name</th><th>Role</th><th>Affiliation</th><th>Visible</th><th></th></tr></thead><tbody>
      {data.map((b) => <tr key={b.id}><td className="mono">{b.ord}</td><td>{b.photo_file_id ? <img className="board-photo" src={`/api/files/${b.photo_file_id}?inline=1`} alt="" style={{ width: 32, height: 32, verticalAlign: 'middle', marginRight: 8 }} /> : null}{b.name}</td><td>{b.role_group}</td><td>{b.affiliation || <span className="muted">—</span>}</td><td>{b.visible ? 'Yes' : 'No'}</td>
        <td style={{ whiteSpace: 'nowrap' }}><button className="btn btn-o btn-s" onClick={() => { setErr(''); setEdit(b); }}>Edit</button>{' '}<button className="btn btn-d btn-s" onClick={async () => { await api('DELETE', `/admin/board/${b.id}`); toast('Removed'); reload(); }}>Remove</button></td></tr>)}
    </tbody></table></div>
    {edit ? <Modal title={edit.id ? `Edit ${edit.name}` : 'Add board member'} onClose={() => setEdit(null)}>
      <form className="form" style={{ maxWidth: 'none' }} onSubmit={save}>
        <div className="row2"><label htmlFor="b-name">Full name with title<input id="b-name" name="name" defaultValue={edit.name} required placeholder="Dr Jane Researcher" /></label>
          <label htmlFor="b-role">Role<input id="b-role" name="role_group" list="roles" defaultValue={edit.role_group} required /><datalist id="roles">{BOARD_GROUPS.map((g) => <option key={g} value={g} />)}</datalist></label></div>
        <div className="row2"><label htmlFor="b-aff">Affiliation<input id="b-aff" name="affiliation" defaultValue={edit.affiliation} /></label><label htmlFor="b-c">Country<input id="b-c" name="country" defaultValue={edit.country} /></label></div>
        <label htmlFor="b-exp">Expertise<input id="b-exp" name="expertise" defaultValue={edit.expertise} /></label>
        <label htmlFor="b-bio">Short biography (optional)<textarea id="b-bio" name="bio" defaultValue={edit.bio} style={{ minHeight: 80 }} /></label>
        <div className="row2"><label htmlFor="b-url">Profile link (optional)<input id="b-url" name="profile_url" type="url" defaultValue={edit.profile_url} placeholder="https://…" /></label><label htmlFor="b-ord">Order<input id="b-ord" name="ord" type="number" defaultValue={edit.ord} /></label></div>
        <label htmlFor="b-photo">Photo (JPG or PNG, optional)<input id="b-photo" name="photo" type="file" accept="image/png,image/jpeg" /></label>
        <label className="check" htmlFor="b-vis"><input type="checkbox" id="b-vis" name="visible" defaultChecked={edit.visible} /> Visible on the website</label>
        {err ? <p className="err">{err}</p> : null}<div><button className="btn btn-p">Save</button></div></form></Modal> : null}
  </>;
}
export default function Page() { return <Portal title="Editorial board" need={['admin']}><Board /></Portal>; }
