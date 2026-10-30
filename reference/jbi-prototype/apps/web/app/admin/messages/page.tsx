'use client';
import { Portal, useLoad } from '@/components/Portal';
import { Note } from '@/components/Brand';
import { api } from '@/lib/client';
function Msgs() {
  const { data, error, reload } = useLoad<any[]>('/admin/messages');
  if (error) return <Note>{error}</Note>;
  if (!data) return <p className="muted">Loading…</p>;
  if (!data.length) return <div className="panel empty">No messages yet. Messages sent from the Contact page appear here.</div>;
  return <div style={{ display: 'grid', gap: 12 }}>{data.map((m) => <div className="card" key={m.id} style={{ opacity: m.handled ? .65 : 1 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><strong>{m.topic}</strong><span className="mono muted" style={{ fontSize: '.8rem' }}>{m.created_at}</span></div>
    <span style={{ fontSize: '.9rem' }}>{m.name} · <span className="mono">{m.email}</span></span>
    <p className="prose-body" style={{ color: 'var(--ink)' }}>{m.message}</p>
    <div><button className="btn btn-o btn-s" onClick={async () => { await api('PUT', `/admin/messages/${m.id}`, { handled: !m.handled }); reload(); }}>{m.handled ? 'Mark as unread' : 'Mark as handled'}</button></div></div>)}</div>;
}
export default function Page() { return <Portal title="Messages" need={['admin']}><Msgs /></Portal>; }
