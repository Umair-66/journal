'use client';
import { useState } from 'react';
import { Portal, useLoad, useToast, Modal, useUser } from '@/components/Portal';
import { Note, StatusPill } from '@/components/Brand';
import { api } from '@/lib/client';
const ROLES = ['author', 'reviewer', 'editor', 'admin'];
function Users() {
  const me = useUser().user;
  const [q, setQ] = useState(''); const [role, setRole] = useState('');
  const { data, error, reload } = useLoad<any[]>(`/admin/users?q=${encodeURIComponent(q)}&role=${role}`, [q, role]);
  const { toast, node } = useToast(); const [err, setErr] = useState('');
  const [edit, setEdit] = useState<any>(null); const [add, setAdd] = useState(false); const [link, setLink] = useState('');
  const act = async (fn: () => Promise<any>, msg: string) => { setErr(''); try { const r = await fn(); toast(msg); reload(); return r; } catch (e: any) { setErr(e.message); } };
  return <>{node}
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
      <input type="search" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 200 }} aria-label="Search users" />
      <select value={role} onChange={(e) => setRole(e.target.value)} style={{ width: 'auto' }} aria-label="Filter by role"><option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}</select>
      <button className="btn btn-p" onClick={() => { setAdd(true); setLink(''); }}>Add user</button>
    </div>
    {err ? <Note>{err}</Note> : null}
    {error ? <Note>{error}</Note> : !data ? <p className="muted">Loading…</p> : <div className="tbl-wrap"><table><thead><tr><th>User</th><th>Roles</th><th>Joined</th><th>Status</th><th></th></tr></thead><tbody>
      {data.map((u) => <tr key={u.id}><td>{u.title ? u.title + ' ' : ''}{u.first_name} {u.last_name}<div className="muted mono" style={{ fontSize: '.74rem' }}>{u.email}{u.email_verified ? '' : ' · unverified'}</div>{u.affiliation ? <div className="muted" style={{ fontSize: '.78rem' }}>{u.affiliation}</div> : null}</td>
        <td>{u.roles.join(', ')}</td><td className="mono">{u.created_at}</td><td><StatusPill s={u.status} /></td>
        <td style={{ whiteSpace: 'nowrap' }}><button className="btn btn-o btn-s" onClick={() => setEdit({ ...u })}>Roles</button>{' '}
          {u.id !== me.id ? <button className={'btn btn-s ' + (u.status === 'active' ? 'btn-d' : 'btn-o')} onClick={() => act(() => api('PUT', `/admin/users/${u.id}`, { status: u.status === 'active' ? 'suspended' : 'active' }), u.status === 'active' ? 'User suspended' : 'User reinstated')}>{u.status === 'active' ? 'Suspend' : 'Reinstate'}</button> : null}{' '}
          <button className="btn btn-o btn-s" onClick={async () => { const r = await act(() => api('POST', `/admin/users/${u.id}/reset-link`), 'Reset link created and emailed'); if (r?.link) setLink(r.link); }}>Reset link</button></td></tr>)}
    </tbody></table></div>}
    {link ? <Note>Password link (valid 2 days, also emailed if email is configured): <span className="mono" style={{ overflowWrap: 'anywhere' }}>{link}</span></Note> : null}
    {edit ? <Modal title={`Roles for ${edit.first_name} ${edit.last_name}`} onClose={() => setEdit(null)}>
      {ROLES.map((r) => <label className="check" key={r} htmlFor={`er-${r}`}><input type="checkbox" id={`er-${r}`} checked={edit.roles.includes(r)} onChange={(e) => setEdit({ ...edit, roles: e.target.checked ? [...edit.roles, r] : edit.roles.filter((x: string) => x !== r) })} /> {r[0].toUpperCase() + r.slice(1)}</label>)}
      <p className="field-hint">Editors can manage manuscripts and reviewers. Admins can also manage users, articles, the board and site settings.</p>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button className="btn btn-o" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-p" onClick={async () => { await act(() => api('PUT', `/admin/users/${edit.id}`, { roles: edit.roles }), 'Roles updated'); setEdit(null); }}>Save roles</button></div></Modal> : null}
    {add ? <Modal title="Add a user" onClose={() => setAdd(false)}>
      <form className="form" style={{ maxWidth: 'none' }} onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const roles = ROLES.filter((r) => f.get('r-' + r));
        const r = await act(() => api('POST', '/admin/users', { first_name: f.get('fn'), last_name: f.get('ln'), email: f.get('em'), affiliation: f.get('af') || '', roles: roles.length ? roles : ['author'] }), 'User created'); if (r?.setup_link) { setLink(r.setup_link); setAdd(false); } }}>
        <div className="row2"><label htmlFor="nu-fn">First name<input id="nu-fn" name="fn" required /></label><label htmlFor="nu-ln">Last name<input id="nu-ln" name="ln" required /></label></div>
        <label htmlFor="nu-em">Email<input id="nu-em" name="em" type="email" required /></label><label htmlFor="nu-af">Affiliation<input id="nu-af" name="af" /></label>
        <fieldset style={{ border: 0, padding: 0, display: 'flex', gap: 16, flexWrap: 'wrap' }}><legend style={{ fontSize: '.9rem', fontWeight: 500, marginBottom: 6 }}>Roles</legend>{ROLES.map((r) => <label className="check" key={r} htmlFor={`nr-${r}`}><input type="checkbox" id={`nr-${r}`} name={'r-' + r} defaultChecked={r === 'editor'} /> {r}</label>)}</fieldset>
        <p className="field-hint">They receive an email with a link to set their password (valid 14 days). The link is also shown here.</p>
        <div><button className="btn btn-p">Create user</button></div></form></Modal> : null}
  </>;
}
export default function Page() { return <Portal title="Users" need={['admin']}><Users /></Portal>; }
