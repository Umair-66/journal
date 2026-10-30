'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Portal, useLoad } from '@/components/Portal';
import { Note, StatusPill } from '@/components/Brand';
const TABS: [string, string][] = [['active', 'Active'], ['submitted', 'New'], ['with_editor', 'With editor'], ['under_review', 'Under review'], ['revised', 'Revised'], ['revision_requested', 'Awaiting authors'], ['accepted', 'Accepted'], ['all', 'All']];
const ACTIVE = ['submitted', 'with_editor', 'under_review', 'revised'];
function Board() {
  const [tab, setTab] = useState('active'); const [q, setQ] = useState('');
  const { data, error } = useLoad<any[]>(`/editor/submissions?status=${tab === 'active' ? 'all' : tab}&q=${encodeURIComponent(q)}`, [tab, q]);
  const stats = useLoad<any>('/editor/stats').data;
  const rows = (data || []).filter((s) => tab !== 'active' || ACTIVE.includes(s.status));
  const bs = stats?.by_status || {};
  return <>
    <div className="stats">{[[ACTIVE.reduce((a, k) => a + (bs[k] || 0), 0), 'Active manuscripts'], [bs.submitted || 0, 'Awaiting screening'], [bs.under_review || 0, 'In peer review'], [stats?.median_days_first_decision != null ? `${stats.median_days_first_decision} d` : '—', 'Median to first decision']].map(([v, l]) => <div className="stat" key={l as string}><b>{v}</b><span>{l}</span></div>)}</div>
    <div className="filters" style={{ margin: 0 }}>{TABS.map(([k, l]) => <button key={k} className="chip" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
    <div className="searchbar" style={{ margin: 0 }}><label htmlFor="eq" className="sr">Search</label><input id="eq" type="search" placeholder="Search by title or manuscript ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {error ? <Note>{error}</Note> : !data ? <p className="muted">Loading…</p> : rows.length ? <div className="tbl-wrap"><table><thead><tr><th>Manuscript</th><th>Submitted</th><th>Editor</th><th>Reviews</th><th>Status</th></tr></thead><tbody>
      {rows.map((s) => <tr key={s.id}><td><Link href={`/editor/submissions/${s.id}`} style={{ fontWeight: 500 }}>{s.title}</Link><div className="muted" style={{ fontSize: '.8rem' }}><span className="mono">{s.code}</span> · v{s.round} · {s.article_type} · {s.submitter}</div></td><td className="mono">{s.submitted_at}</td><td>{s.editor || <span className="muted">Unassigned</span>}</td><td className="mono">{s.reviews_done}/{s.reviews_total}</td><td><StatusPill s={s.status} /></td></tr>)}
    </tbody></table></div> : <div className="panel empty">No manuscripts in this view.</div>}
  </>;
}
export default function Page() { return <Portal title="Editorial workspace" need={['editor', 'admin']}><Board /></Portal>; }
