'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Portal, useLoad, useToast } from '@/components/Portal';
import { Note } from '@/components/Brand';
import { api } from '@/lib/client';
const JFIELDS: [string, string][] = [['publisher', 'Publisher'], ['publishing_model', 'Publishing model'], ['issn_online', 'ISSN (online)'], ['issn_print', 'ISSN (print)'], ['abbreviation', 'Abbreviation'], ['frequency', 'Publication frequency'], ['editorial_email', 'Editorial email'], ['editorial_office', 'Editorial office'], ['launch_year', 'Launch year']];
function Overview() {
  const { data, error, reload } = useLoad<any>('/admin/overview');
  const { toast, node } = useToast(); const [err, setErr] = useState('');
  if (error) return <Note>{error}</Note>;
  if (!data) return <p className="muted">Loading…</p>;
  const st = data.settings;
  const save = async (body: any) => { setErr(''); try { await api('PUT', '/admin/settings', body); toast('Settings saved'); reload(); } catch (e: any) { setErr(e.message); } };
  return <>{node}
    <div className="stats">{[[data.users, 'Registered users', '/admin/users'], [data.submissions, 'Submissions', '/editor'], [data.articles, 'Published articles', '/admin/articles'], [data.unread_messages, 'Unread messages', '/admin/messages']].map(([v, l, h]) => <Link className="stat" key={l} href={h} style={{ textDecoration: 'none', color: 'inherit' }}><b>{v}</b><span>{l}</span></Link>)}</div>
    {err ? <Note>{err}</Note> : null}
    <section style={{ display: 'grid', gap: 10 }}><h2 style={{ fontSize: '1.2rem' }}>Site switches</h2><div className="tbl-wrap">
      {[['submissions_open', 'Accept new submissions', 'Turns the online submission form on or off.'], ['show_fees_page', 'Show publication fees page', 'Hide it until the publisher confirms charges.']].map(([k, t, d]) =>
        <div className="setting" key={k}><div><strong>{t}</strong><small>{d}</small></div><label className="switch" htmlFor={`s-${k}`}><input type="checkbox" id={`s-${k}`} checked={!!st[k]} onChange={(e) => save({ [k]: e.target.checked })} /><span /><b className="sr">{t}</b></label></div>)}
      <form className="setting" onSubmit={(e) => { e.preventDefault(); save({ maintenance_notice: String(new FormData(e.currentTarget).get('mn') || '') }); }}><div style={{ flex: 1 }}><strong>Site-wide notice</strong><small>Shown in a bar at the top of every page. Leave empty to hide.</small><input name="mn" defaultValue={st.maintenance_notice} style={{ marginTop: 8 }} maxLength={500} /></div><button className="btn btn-o btn-s">Save</button></form>
    </div></section>
    <section style={{ display: 'grid', gap: 10 }}><h2 style={{ fontSize: '1.2rem' }}>Journal information</h2><p className="muted" style={{ fontSize: '.9rem' }}>These values appear in the journal banner, footer, About and Contact pages. Update them when ISSN, publisher and email are confirmed.</p>
      <form className="panel form" style={{ maxWidth: 'none' }} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const j: any = { ...st.journal }; JFIELDS.forEach(([k]) => { j[k] = String(f.get(k) || ''); }); j.launch_year = Number(j.launch_year) || j.launch_year; save({ journal: j }); }}>
        <div className="grid2">{JFIELDS.map(([k, l]) => <label key={k} htmlFor={`j-${k}`}>{l}<input id={`j-${k}`} name={k} defaultValue={st.journal?.[k] ?? ''} /></label>)}</div>
        <div><button className="btn btn-p">Save journal information</button></div></form></section>
    <p className="muted" style={{ fontSize: '.86rem' }}><Link href="/admin/audit">View the admin activity log</Link></p>
  </>;
}
export default function Page() { return <Portal title="Admin overview" need={['admin']}><Overview /></Portal>; }
